import type { Prisma } from "@prisma/client";
import { applicationsPaused } from "@/lib/application-pause";
import { prisma } from "@/lib/db";
import { isScheduledUserNotificationKind, scheduledUserNotificationsHeld } from "@/lib/user-notification-guard";

/**
 * Quota email platform-wide. Resend free tier: 100/giorno, 3000/mese.
 * Lavoriamo a margine (95/2900 di default) per evitare hard-fail.
 * Override via env: RESEND_DAILY_LIMIT, RESEND_MONTHLY_LIMIT.
 *
 * Quando ci avviciniamo/superiamo il limite:
 *  - NON inviamo l'email
 *  - MA la candidatura continua il suo processing (AI, DB, Playwright)
 *  - logghiamo il fatto
 */

const DEFAULT_DAILY = 95;
const DEFAULT_MONTHLY = 2900;

function limits(): { daily: number; monthly: number } {
  const daily = Number(process.env.RESEND_DAILY_LIMIT ?? DEFAULT_DAILY);
  const monthly = Number(process.env.RESEND_MONTHLY_LIMIT ?? DEFAULT_MONTHLY);
  return {
    daily: Number.isFinite(daily) && daily > 0 ? daily : DEFAULT_DAILY,
    monthly: Number.isFinite(monthly) && monthly > 0 ? monthly : DEFAULT_MONTHLY,
  };
}

function dayStart(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

function monthStart(): Date {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/** Ritorna { allowed, reason } — allowed=false se siamo oltre il limite. */
export async function canSendEmail(db: Pick<Prisma.TransactionClient, "emailLog"> = prisma): Promise<{
  allowed: boolean;
  reason: string | null;
  today: number;
  month: number;
  daily: number;
  monthly: number;
}> {
  const { daily, monthly } = limits();
  const [today, month] = await Promise.all([
    db.emailLog.count({ where: { createdAt: { gte: dayStart() } } }),
    db.emailLog.count({ where: { createdAt: { gte: monthStart() } } }),
  ]);
  if (today >= daily) {
    return {
      allowed: false,
      reason: `daily limit reached (${today}/${daily})`,
      today,
      month,
      daily,
      monthly,
    };
  }
  if (month >= monthly) {
    return {
      allowed: false,
      reason: `monthly limit reached (${month}/${monthly})`,
      today,
      month,
      daily,
      monthly,
    };
  }
  return { allowed: true, reason: null, today, month, daily, monthly };
}

export type EmailKind =
  | "release_canary"
  | "email_test"
  | "cv_ready"
  | "payment_failed"
  | "application_sent"
  | "application_manual"
  | "application_no_reply_yet"
  | "daily_summary"
  | "signup_verify"
  | "password_reset"
  | "welcome"
  | "magic_link"
  | "onboarding_nudge"
  | "upgrade_nudge"
  | "weekly_digest"
  | "auto_apply_invite"
  | "trial_started"
  | "trial_granted"
  | "trial_ending"
  | "trial_ended"
  | "trial_day_3"
  | "trial_day_6"
  | "checkout_recovery"
  | "checkout_feedback"
  | "founder_alert"
  | "reactivation_blast"
  | "privacy_consent_nudge"
  | "pending_questions_nudge"
  | "trial_extension"
  | "other";

// Only promotional reminders use these stricter guards. Essential access,
// billing, screening questions, privacy and application mail keep their path.
const GROWTH_KINDS: EmailKind[] = [
  "onboarding_nudge", "upgrade_nudge", "weekly_digest",
  "trial_ending", "trial_ended", "trial_day_3", "trial_day_6",
  "checkout_recovery", "checkout_feedback",
];
const GROWTH_DAY_CAP = 20;
const LOCAL_DAILY_RESERVE = 25;
const LOCAL_MONTHLY_RESERVE = 100;
const GROWTH_GAP_MS = 400;
const GROWTH_COOLDOWN_MS = 60_000;
type SendResult = { sent: boolean; reason: string | null };
let growthTail: Promise<unknown> = Promise.resolve();
let growthCooldownUntil = 0;

function declineGrowth(reason: string): SendResult {
  return { sent: false, reason };
}

/** A conservative app-side budget, not the Resend team's live usage. */
async function sendGrowthEmail(kind: EmailKind, to: string, sendFn: () => Promise<void>): Promise<SendResult> {
  const operation = growthTail.then(async () => {
    if (Date.now() < growthCooldownUntil) return declineGrowth("growth_provider_cooldown");
    let accepted = false;
    try {
      return await prisma.$transaction(async (tx) => {
        // Serialize only growth sends across cron, admin and server instances.
        // On contention elsewhere, let the candidate's existing cadence expire or retry later.
        const [row] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(1735274851, 20261217) AS locked`;
        if (!row?.locked) return declineGrowth("growth_lock_busy");
        const q = await canSendEmail(tx);
        if (!q.allowed || q.today >= q.daily - LOCAL_DAILY_RESERVE || q.month >= q.monthly - LOCAL_MONTHLY_RESERVE) {
          return declineGrowth("growth_quota_reserved");
        }
        const todayGrowth = await tx.emailLog.count({
          where: { kind: { in: GROWTH_KINDS }, createdAt: { gte: dayStart() } },
        });
        if (todayGrowth >= GROWTH_DAY_CAP) return declineGrowth("growth_daily_cap");

        try {
          await sendFn();
          accepted = true;
          await tx.emailLog.create({ data: { kind, to } });
          return { sent: true, reason: null };
        } catch (error) {
          if (accepted) throw error;
          const message = error instanceof Error ? error.message : "";
          if (/(?:\b429\b|rate.?limit|daily_quota_exceeded|monthly_quota_exceeded)/i.test(message)) {
            growthCooldownUntil = Date.now() + GROWTH_COOLDOWN_MS;
            console.warn("[email-quota] growth provider throttled");
            return declineGrowth("growth_provider_cooldown");
          }
          return declineGrowth("growth_provider_error");
        } finally {
          // Keep the lock across the short pause so different instances cannot burst.
          await new Promise<void>((resolve) => setTimeout(resolve, GROWTH_GAP_MS));
        }
      }, { maxWait: 2_000, timeout: 12_000 });
    } catch {
      console.warn(accepted ? "[email-quota] accepted growth email could not be logged" : "[email-quota] growth guard unavailable");
      // Do not immediately replay a message that the provider already accepted.
      return accepted ? { sent: true, reason: null } : declineGrowth("growth_guard_unavailable");
    }
  });
  growthTail = operation.catch(() => undefined);
  return operation;
}

/** Marca un'email come effettivamente consegnata per il tracking quota. */
export async function recordEmailSent(
  kind: EmailKind,
  to: string,
): Promise<void> {
  try {
    await prisma.emailLog.create({ data: { kind, to } });
  } catch (err) {
    console.warn("[email-quota] log write failed", err);
  }
}

/**
 * Helper unificato: verifica quota + invia + logga. Se bloccato ritorna
 * { sent: false, reason }. Il chiamante decide se loggare/avvisare.
 */
export async function sendWithinQuota(
  kind: EmailKind,
  to: string,
  sendFn: () => Promise<void>,
): Promise<{ sent: boolean; reason: string | null }> {
  if (applicationsPaused() && ["cv_ready", "application_sent", "application_manual", "application_no_reply_yet", "daily_summary"].includes(kind)) {
    return { sent: false, reason: "applications_paused" };
  }
  if (isScheduledUserNotificationKind(kind) && scheduledUserNotificationsHeld().held) {
    return { sent: false, reason: "user_notifications_held" };
  }
  if (GROWTH_KINDS.includes(kind)) return sendGrowthEmail(kind, to, sendFn);
  const q = await canSendEmail();   const ESSENTIAL: EmailKind[] = ["signup_verify", "password_reset", "magic_link", "welcome", "application_sent", "application_manual", "cv_ready", "payment_failed", "trial_started", "trial_granted", "privacy_consent_nudge", "pending_questions_nudge"];   if (q.allowed && !ESSENTIAL.includes(kind) && q.today >= q.daily - 20) {     return { sent: false, reason: "quota_reserved_for_essential" };   }
  if (!q.allowed) {
    console.warn(
      `[email-quota] SKIP ${kind} (${q.reason}; today=${q.today}/${q.daily} month=${q.month}/${q.monthly})`,
    );
    return { sent: false, reason: q.reason };
  }
  try {
    await sendFn();
    await recordEmailSent(kind, to);
    return { sent: true, reason: null };
  } catch (err) {
    // Non registriamo il log se il send ha fallito → non conta verso la quota
    throw err;
  }
}
