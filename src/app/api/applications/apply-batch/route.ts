import { catalogueJobVisible } from "@/lib/job-catalogue-policy";
import { providerOfferAllowed } from "@/lib/application-provider-policy";
import { rolloutCreationBlocked } from "@/lib/application-rollout";
import { applicationsPaused } from "@/lib/application-pause";
import { applicationPrerequisiteBlock } from "@/lib/application-prerequisites";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { monthlyQuotaSince } from "@/lib/admin-user-actions";
import { getCurrentUser } from "@/lib/session";
import { enqueueApplication } from "@/lib/application-queue";
import { dailyApplicationLimit, getLimits, effectiveTier, requiresPaymentMethodBeforeApp, usesFreeWeeklyQuota, freeWeeklyApplyQuota } from "@/lib/billing";
import { countDailyCapUsage, weeklyQuotaUsageWhere } from "@/lib/daily-application-cap";
import { quickMatchScore } from "@/lib/match-score";
import { rowToProfile } from "@/lib/cv-profile-types";
import { resolveSession } from "@/lib/apply-session";
import { applyBatchLimiter } from "@/lib/rate-limit";
import { recordConversionEvent } from "@/lib/conversion-events";
import { AnalyticsEvent } from "@/lib/analytics";
import { isAtsTestJobSource } from "@/lib/ats-test-capability";
import { findClosedJobIds, JOB_CLOSED_NOT_QUEUED_MESSAGE } from "@/lib/apply-liveness-precheck";

export const runtime = "nodejs";
export const maxDuration = 60;

function randomToken(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const bodySchema = z.object({
  // 500 max per request — abbastanza per la job board del giorno;
  // batch più grandi vanno chunkati lato client.
  jobIds: z.array(z.string().min(1)).min(1).max(500),
});

function portalOf(url: string): string {
  const u = url.toLowerCase();
  if (u.includes("linkedin")) return "linkedin";
  if (u.includes("indeed")) return "indeed";
  if (u.includes("greenhouse")) return "greenhouse";
  if (u.includes("lever.co")) return "lever";
  if (u.includes("workable.com")) return "workable";
  if (u.includes("infojobs")) return "infojobs";
  return "other";
}

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { error: "unauthenticated", message: "Devi loggarti." },
        { status: 401 },
      );
    }

    if (applicationsPaused()) {
      return NextResponse.json({ error: "applications_paused", message: "Invii temporaneamente in pausa per manutenzione." }, { status: 503 });
    }

    if (rolloutCreationBlocked()) {
      return NextResponse.json({ error: "application_rollout_closed", message: "Invii temporaneamente sospesi." }, { status: 503 });
    }

    const prerequisite = applicationPrerequisiteBlock(user);
    if (prerequisite) return NextResponse.json(prerequisite.body, { status: prerequisite.status });

    const freeWeekly = usesFreeWeeklyQuota(user);
    if (user.subscriptionStatus === "paused" || (user.pausedUntil && user.pausedUntil > new Date())) {
      return NextResponse.json({error: "subscription_paused", message: "Abbonamento in pausa."}, {status: 409});
    }
    if (!freeWeekly && requiresPaymentMethodBeforeApp(user)) {
      return NextResponse.json(
        { error: "payment_method_required", message: "Completa l'attivazione del pagamento per iniziare a candidarti.", redirect: "/start-membership" },
        { status: 402 },
      );
    }

    // Rate limit globale (conta una sola chiamata, il limite reale è monthly)
    const rl = await applyBatchLimiter.limit(`user:${user.id}:batch`);
    if (!rl.success) {
      return NextResponse.json(
        {
          error: "rate_limit",
          message: "Troppe candidature. Riprova tra qualche minuto.",
          reset: rl.reset,
        },
        { status: 429 },
      );
    }

    const json = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      const tooMany = parsed.error.issues.some((i) => i.code === "too_big");
      return NextResponse.json(
        {
          error: "validation",
          message: tooMany
            ? "Troppi job in una sola richiesta (max 500). Processiamo a batch."
            : "Richiesta non valida.",
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }
    const { jobIds } = parsed.data;

    // --- CV check ---
    const cv = await prisma.cVDocument.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    });
    if (!cv) {
      return NextResponse.json(
        { error: "missing_cv", message: "Carica prima il tuo CV." },
        { status: 409 },
      );
    }

    // --- Paywall per-tier ---
    const tier = effectiveTier(user);
    const limits = getLimits(tier);
    const [usedThisMonth, usedToday, prefs, profileRow] = await Promise.all([
      prisma.application.count({
        where: { userId: user.id, createdAt: { gte: monthlyQuotaSince((user as { quotaResetAt?: Date | null }).quotaResetAt ?? null) }, status: { notIn: ["failed", "diagnostic"] } },
      }),
      countDailyCapUsage(prisma, user.id),
      prisma.userPreferences.findUnique({
        where: { userId: user.id },
        select: { autoApplyMode: true, matchMin: true, dailyCap: true },
      }),
      prisma.cVProfile.findUnique({ where: { userId: user.id } }),
    ]);
    const weeklyUsed = freeWeekly ? await prisma.application.count({where: weeklyQuotaUsageWhere(user.id)}) : 0;
    const remainingQuota = freeWeekly ? Math.max(0, freeWeeklyApplyQuota() - weeklyUsed) :
      limits.monthlyApplications === Infinity
        ? Infinity
        : Math.max(0, limits.monthlyApplications - usedThisMonth);

    if (remainingQuota === 0) {
      return NextResponse.json(
        {
          error: freeWeekly ? "weekly_limit" : "paywall",
          message: freeWeekly ? "Hai raggiunto la quota gratuita degli ultimi sette giorni." :
            tier === "free"
              ? "La prova è terminata. Scegli Pro per continuare a inviare candidature."
              : `Hai esaurito il limite mensile del piano ${tier}.`,
          tier,
        },
        { status: freeWeekly ? 429 : 402 },
      );
    }
    const dailyLimit = freeWeekly ? freeWeeklyApplyQuota() : dailyApplicationLimit(user, prefs?.dailyCap);
    const remainingToday = Math.max(0, dailyLimit - usedToday);
    if (remainingToday === 0) {
      return NextResponse.json(
        {
          error: dailyLimit === 0 ? "paywall" : "daily_limit",
          message:
            dailyLimit === 0
              ? "La prova è terminata: il tuo account è in pausa. Scegli Pro per continuare a inviare candidature."
              : `Hai raggiunto il limite di ${dailyLimit} candidature per oggi. Torna domani oppure passa a Pro.`,
          limit: dailyLimit,
        },
        { status: dailyLimit === 0 ? 402 : 429 },
      );
    }

    // Fetch jobs and dedupe against already-applied + aziende escluse
    const [jobs, already, full] = await Promise.all([
      prisma.job.findMany({ where: { id: { in: jobIds } } }),
      prisma.application.findMany({
        where: { userId: user.id, jobId: { in: jobIds } },
        select: { jobId: true },
      }),
      prisma.user.findUnique({
        where: { id: user.id },
        select: { avoidCompanies: true },
      }),
    ]);
    const alreadySet = new Set(already.map((a) => a.jobId));
    const avoidSet = new Set(
      (full?.avoidCompanies ?? "")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    );
    const toApply = jobs.filter(
      (j) =>
        !isAtsTestJobSource(j.source) &&
        !alreadySet.has(j.id) &&
        !(j.company && avoidSet.has(j.company.toLowerCase())),
    );
    const excludedByCompany =
      jobs.length - alreadySet.size - toApply.length;

    const capped = toApply.filter(job => providerOfferAllowed(job.url) && catalogueJobVisible(job)).slice(0, Math.min(remainingToday, remainingQuota));

    // --- Auto-apply mode + match threshold + CV profile ---
    type Mode = "off" | "manual" | "hybrid" | "auto";
    const mode: Mode = (prefs?.autoApplyMode as Mode) ?? "manual";
    const matchMin = prefs?.matchMin ?? 0;
    const profile = profileRow ? rowToProfile(profileRow) : null;
    if (mode === "off") {
      return NextResponse.json(
        {
          error: "auto_apply_off",
          message:
            "L'auto-apply è disattivato. Vai in Preferenze per riattivarlo.",
        },
        { status: 409 },
      );
    }

    // Dead postings (HTTP 404/410 etc.) are never turned into applications: an
    // aggregator catalogue holds many stale rows, and queueing them only makes
    // the user wait for a worker tick to receive a "failed" row.
    const closedIds = await findClosedJobIds(capped);
    let closed = 0;                // annunci già chiusi: nessuna candidatura creata
    let enqueued = 0;             // inviate direttamente
    let awaitingConsent = 0;      // messe in coda "attesa consenso"
    let belowThreshold = 0;       // auto: saltate perché sotto soglia
    const errors: Array<{ jobId: string; error: string }> = toApply.filter(job => !providerOfferAllowed(job.url) || !catalogueJobVisible(job)).map(job => ({jobId: job.id, error: "Questo portale richiede candidatura diretta sul sito dell’azienda."}));

    for (const job of capped) {
      if (closedIds.has(job.id)) { closed++; errors.push({ jobId: job.id, error: JOB_CLOSED_NOT_QUEUED_MESSAGE }); continue; }
      if (!providerOfferAllowed(job.url) || !catalogueJobVisible(job)) { errors.push({jobId: job.id, error: "Questo portale richiede candidatura diretta sul sito dell’azienda."}); continue; }
      try {
        let score = 100;
        if (profile) {
          score = quickMatchScore(
            profile,
            `${job.title}\n${job.company ?? ""}\n${job.description}`,
          );
        }

        // Routing per modalità — la sessione può forzare awaiting_consent
        const session = await resolveSession(user.id, {
          title: job.title,
          category: job.category,
        });
        if(session.completedAt||['completed','cancelled'].includes(session.status)||session.sentCount>=session.targetCount)continue;
        let initialStatus: "queued" | "awaiting_consent";
        if (session.status === "paused") {
          initialStatus = "awaiting_consent";
        } else if (mode === "auto") {
          if (matchMin > 0 && score < matchMin) {
            belowThreshold++;
            continue;
          }
          initialStatus = "queued";
        } else if (mode === "manual") {
          initialStatus = "awaiting_consent";
        } else {
          // hybrid: se ≥ soglia → queued, altrimenti awaiting_consent
          initialStatus =
            matchMin > 0 && score < matchMin ? "awaiting_consent" : "queued";
        }

        const portal = portalOf(job.url);
        // Recheck immediately before creation, including each selected batch job.
        if (rolloutCreationBlocked()) break;
        const createdAt = new Date();
        const application = await prisma.application.create({
          data: {
            userId: user.id,
            jobId: job.id,
            portal,
            status: initialStatus,
            createdAt,
            consentGrantedAt: initialStatus === "queued" ? createdAt : null,
            trackingToken: randomToken(),
            atsScore: score,
            sessionId: session.id,
          },
        });
        await recordConversionEvent(AnalyticsEvent.APPLICATION_CREATED, {
          userId: user.id,
          properties: { mode, consentRequired: initialStatus === "awaiting_consent" },
          dedupeKey: `application_created:${application.id}`,
        });
        if (initialStatus === "queued") {
          await enqueueApplication(application.id, { preserveClaim: true });
          enqueued++;
        } else {
          awaitingConsent++;
        }
      } catch (err) {
        errors.push({
          jobId: job.id,
          error: err instanceof Error ? err.message : "unknown",
        });
      }
    }

    return NextResponse.json({
      ok: true,
      enqueued,
      awaitingConsent,
      skipped: jobs.length - capped.length,
      closed,
      alreadyApplied: alreadySet.size,
      excludedByCompany,
      belowThreshold,
      matchMin,
      mode,
      errors,
      dailyRemaining: Math.max(0, remainingToday - enqueued - awaitingConsent),
      remaining:
        remainingQuota === Infinity
          ? null
          : Math.max(0, remainingQuota - enqueued - awaitingConsent),
    });
  } catch (err) {
    console.error("[api/applications/apply-batch]", err);
    return NextResponse.json(
      { error: "internal", message: err instanceof Error ? err.message : "Errore" },
      { status: 500 },
    );
  }
}
