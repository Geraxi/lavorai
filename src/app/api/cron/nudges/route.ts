import { NextResponse, type NextRequest } from "next/server";
import { applicationsPaused } from "@/lib/application-pause";
import { runOnboardingNudges } from "@/lib/onboarding-nudge";
import { runUpgradeNudges } from "@/lib/upgrade-nudge";
import { lifecycleNudgeCaps } from "@/lib/lifecycle-nudge-caps";
import { runAutoApplyCron } from "@/lib/auto-apply-cron";
import { syncAtsJobs } from "@/lib/scrapers/sync-jobs";
import { runCronSelfHeal } from "@/lib/cron-self-heal";
import { runNoReplyFollowups } from "@/lib/no-reply-followup";
import { runDailySummary } from "@/lib/daily-summary";
import { runWeeklyDigest } from "@/lib/weekly-digest";
import { runTrialNudges } from "@/lib/trial";
import { runCheckoutRecovery } from "@/lib/checkout-recovery";
import { runMailboxDigest } from "@/lib/application-mailbox-digest";
import { createResendMailboxMailer } from "@/lib/application-mailbox-notify";
import { purgeExpiredMailbox } from "@/lib/application-mailbox-store";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Vercel Cron giornaliero (l'unico cron garantito dal piano attuale).
 * Fa tutto in cascata: sync-jobs → self-heal → auto-apply → nudges.
 *
 * Se il piano upgrada e i cron dedicati (sync-jobs / auto-apply in
 * vercel.json) partono davvero, questa cascata resta idempotente.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const adminKey = process.env.ADMIN_SYNC_KEY;
  const auth = request.headers.get("authorization");
  const xAdmin = request.headers.get("x-admin-key");
  const authorized =
    (cronSecret && auth === `Bearer ${cronSecret}`) ||
    (adminKey && xAdmin === adminKey);
  if (!authorized) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const t0 = Date.now();
  const paused = applicationsPaused();

  // 1. Sync pool (nuovi job entrano) — fallisce silente se rate-limit.
  const sync = await syncAtsJobs().catch((err) => ({ error: String(err) }));

  // 2–3. Application work is kill-switched. User-facing notification
  // emails below still run (onboarding, digest, trial — to our users).
  const heal = paused
    ? { paused: true, reason: "applications_paused" }
    : await runCronSelfHeal().catch((err) => ({ error: String(err) }));
  const autoApply = paused
    ? { paused: true, reason: "applications_paused" }
    : await runAutoApplyCron().catch((err) => ({ error: String(err) }));

  // 4. Nudges + follow-up "no reply yet" per candidature silenti da >3gg
  //    + daily summary a ogni utente attivo nelle 24h (copre il gap
  //    "auto mode + 0 success" dove l'utente prima non riceveva nulla).
  const mailboxMailer = createResendMailboxMailer();
  // Env caps keep onboarding/upgrade from filling the shared daily email quota.
  const caps = lifecycleNudgeCaps();
  // Sequential, essential-first: avoid bursting the shared Resend daily quota.
    const trial = await runTrialNudges({}).catch((err) => ({ error: String(err) }));
    const mailboxDigest = mailboxMailer
      ? await runMailboxDigest({ send: mailboxMailer }).catch((err) => ({ error: String(err) }))
      : { skipped: "no_resend_key" };
    const dailySummary = await runDailySummary({}).catch((err) => ({ error: String(err) }));
    const noReply = await runNoReplyFollowups({}).catch((err) => ({ error: String(err) }));
    const onboarding = await runOnboardingNudges({ cap: caps.onboarding }).catch((err) => ({ error: String(err) }));
    const upgrade = await runUpgradeNudges({ cap: caps.upgrade }).catch((err) => ({ error: String(err) }));
    const weeklyDigest = await runWeeklyDigest({}).catch((err) => ({ error: String(err) }));
    const checkoutRecovery = await runCheckoutRecovery({}).catch((err) => ({ error: String(err) }));
    const mailboxRetention = await purgeExpiredMailbox().catch((err) => ({ error: String(err) }));
  
  return NextResponse.json({
    ok: true,
    ms: Date.now() - t0,
    sync,
    heal,
    autoApply,
    onboarding,
    upgrade,
    noReply,
    dailySummary,
    weeklyDigest,
    trial,
    checkoutRecovery,
    mailboxDigest,
    mailboxRetention,
  });
}
