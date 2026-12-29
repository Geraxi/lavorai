import type { Job, Prisma, PrismaClient } from "@prisma/client";
import { isTestAccount } from "@/lib/admin";
import { applicationsPaused } from "@/lib/application-pause";
import { automaticApplicationsBlocked } from "@/lib/application-rollout";
import { providerOfferAllowed } from "@/lib/application-provider-policy";
import { assistedReviewEnabled } from "@/lib/assisted-review-feature";
import { assistedOpportunity } from "@/lib/assisted-opportunity";
import { readAssistedForm, type AssistedPacket } from "@/lib/assisted-packet";
import { isCurrentPaidPlan, profileHasMatcherContent } from "@/lib/auto-apply-selection";
import { parsePreferenceList } from "@/lib/auto-apply-preferences";
import { rowToProfile } from "@/lib/cv-profile-types";
import { PUBLICATION_FRESH_MS } from "@/lib/job-catalogue-policy";
import { quickMatchScore } from "@/lib/match-score";
import { paidRoleTitleTokenGroups, titleTokenWhere } from "@/lib/role-query";
import { titleMatchesAnyRole } from "@/lib/role-match";

// A customer who has no sendable matches should see one usable next action,
// not an invisible rejection or a queue row masquerading as a submission.
// This lane is independent of sendability, never calls a worker or POSTs data
// to the employer. It prepares the existing assisted workspace only.
export const PAID_REVIEW_POOL_LIMIT = 80;
const FORM_BUDGET_MS = 13_000;
const MAX_REVIEW_FORM_PROBES = 3;
export type PaidReviewDiagnostics = Partial<Record<
  "owner_ineligible" | "existing_draft" | "roles_missing" | "pool_rows" | "pool_capped" | "preferences_or_publication" | "round_inactive" | "profile_empty" | "score_below" | "form_unavailable" | "form_unsupported" | "concurrent_change" | "deferred" | "prepared" | "standard_action_exists" | "review_error", number>>;
function count(stats: PaidReviewDiagnostics | undefined, key: keyof PaidReviewDiagnostics, n=1) {
  if (stats) stats[key] = (stats[key] ?? 0) + n;
}
const ownerSelect = {
  email: true, suspendedAt: true, emailVerified: true, onboardedAt: true, privacyConsentAt: true,
  tier: true, subscriptionStatus: true, currentPeriodEnd: true, pausedUntil: true, seniority: true, avoidCompanies: true,
  preferences: { select: { autoApplyMode: true, rolesJson: true, locationsJson: true, sourcesJson: true, employmentType: true, salaryMin: true, protectedCategory: true, matchMin: true } },
  cvProfile: { select: { title: true, summary: true, skillsJson: true, experiencesJson: true } },
  cvDocuments: { where: { extractedText: { not: "" } }, orderBy: { createdAt: "desc" }, take: 1,
    select: { id: true, originalFilename: true } },
  applicationSessions: { select: { id: true, title: true, label: true, status: true, sentCount: true, targetCount: true, completedAt: true } },
} satisfies Prisma.UserSelect;
type Owner = Prisma.UserGetPayload<{ select: typeof ownerSelect }>;

function eligibleOwner(owner: Owner | null, now: Date): owner is Owner & { preferences: NonNullable<Owner["preferences"]>; cvProfile: NonNullable<Owner["cvProfile"]> } {
  return !!owner && !isTestAccount(owner.email) && !owner.suspendedAt && !!owner.emailVerified && !!owner.onboardedAt
    && !!owner.privacyConsentAt && isCurrentPaidPlan(owner, now) && (!owner.pausedUntil || owner.pausedUntil <= now)
    && !!owner.preferences && ["auto", "hybrid"].includes(owner.preferences.autoApplyMode)
    && !!owner.cvProfile && owner.cvDocuments.length > 0;
}

function reviewMatch(owner: Owner, job: Job, now: Date, stats?: PaidReviewDiagnostics) {
  if (!eligibleOwner(owner, now) || !providerOfferAllowed(job.url) || job.applicationFormCapability !== "questions") { count(stats,"preferences_or_publication"); return null; }
  const p = owner.preferences;
  const roles = parsePreferenceList(p.rolesJson) ?? [];
  const locations = parsePreferenceList(p.locationsJson) ?? [];
  const opportunity = assistedOpportunity(job, { ...p, roles, locations, seniority: owner.seniority, avoidCompanies: owner.avoidCompanies }, now);
  if (!opportunity) { count(stats,"preferences_or_publication"); return null; }
  // Avoid reviving a paused/completed search round. Legacy accounts with no
  // matching round still use their explicit saved role preferences.
  const relevant = owner.applicationSessions.filter(s => titleMatchesAnyRole(job.title, [s.title ?? s.label], owner.seniority));
  if (relevant.length && !relevant.some(s => ["active", "auto"].includes(s.status) && !s.completedAt && s.sentCount < s.targetCount)) { count(stats,"round_inactive"); return null; }
  const profile = rowToProfile({ ...owner.cvProfile, firstName: "", lastName: "", email: "", phone: "", city: "", educationJson: "[]", languagesJson: "[]", linksJson: "[]" });
  if (!profileHasMatcherContent(profile)) { count(stats,"profile_empty"); return null; }
  const score = quickMatchScore(profile, `${job.title}\n${job.company ?? ""}\n${job.description}`);
  if (score === 100 || score < Math.max(0, p.matchMin)) { count(stats,"score_below"); return null; }
  return { score, url: opportunity.url, cv: owner.cvDocuments[0] };
}

export async function preparePaidAssistedReview(db: PrismaClient, userId: string, deadline: number,
  readForm: typeof readAssistedForm = readAssistedForm, stats?: PaidReviewDiagnostics): Promise<"prepared" | "none" | "deferred"> {
  if (!assistedReviewEnabled() || applicationsPaused() || automaticApplicationsBlocked() || Date.now() + FORM_BUDGET_MS >= deadline) { count(stats,"deferred"); return "deferred"; }
  const now = new Date();
  const owner = await db.user.findUnique({ where: { id: userId }, select: ownerSelect });
  if (!eligibleOwner(owner, now)) { count(stats,"owner_ineligible"); return "none"; }
  const existing = await db.application.findFirst({ where: { userId, status: "assisted_draft" }, select: { id: true } });
  if (existing) { count(stats,"existing_draft"); return "none"; }
  const roles = parsePreferenceList(owner.preferences.rolesJson) ?? [];
  const groups = paidRoleTitleTokenGroups(roles);
  if (!groups.length) { count(stats,"roles_missing"); return "none"; }
  const jobs = await db.job.findMany({ where: {
    source: "recruitee", closedAt: null, applicationFormCapability: "questions",
    publicationVerifiedAt: { gte: new Date(+now - PUBLICATION_FRESH_MS), lte: now },
    applications: { none: { userId } }, dismissals: { none: { userId } },
    OR: groups.map(tokens => ({ AND: tokens.map(token => titleTokenWhere(token, true) as Prisma.JobWhereInput) })),
  }, orderBy: [{ publicationVerifiedAt: "desc" }, { id: "asc" }], take: PAID_REVIEW_POOL_LIMIT });
  count(stats,"pool_rows",jobs.length);
  if (jobs.length === PAID_REVIEW_POOL_LIMIT) count(stats,"pool_capped");
  const ranked = jobs.flatMap(job => { const match = reviewMatch(owner, job, now, stats); return match ? [{ job, ...match }] : []; })
    .sort((a, b) => b.score - a.score || a.job.id.localeCompare(b.job.id));
  // Probe at most three already-eligible offers, with the original absolute
  // deadline. A stale/unsupported top result must not starve a valid next form.
  // These are public schema GETs only; no approval, provider POST or quota.
  let selected: typeof ranked[number] | undefined;
  let snapshot: Awaited<ReturnType<typeof readAssistedForm>> | null = null;
  for (const candidate of ranked.slice(0,MAX_REVIEW_FORM_PROBES)) {
    if (Date.now() + FORM_BUDGET_MS >= deadline) { count(stats,"deferred"); return "deferred"; }
    const form = await readForm(candidate.url,candidate.job.externalId).catch(() => null);
    if (!form) { count(stats,"form_unavailable"); continue; }
    if (!form.questions.some(q=>q.required) || form.questions.some(q=>q.required&&q.unsupported)) { count(stats,"form_unsupported"); continue; }
    selected=candidate; snapshot=form; break;
  }
  if (!selected || !snapshot) return "none";
  const chosen=selected, captured=snapshot;
  const result = await db.$transaction(async tx => {
    // Same owner serialization as the assisted workspace, plus current account,
    // current posting, and existing-app checks before committing the draft.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${userId}))`;
    if (!assistedReviewEnabled() || applicationsPaused() || automaticApplicationsBlocked()) return "deferred";
    const freshOwner = await tx.user.findUnique({ where: { id: userId }, select: ownerSelect });
    const freshJob = await tx.job.findUnique({ where: { id: chosen.job.id } });
    if (!freshOwner || !freshJob || freshJob.externalId !== chosen.job.externalId) return "none";
    const match = reviewMatch(freshOwner, freshJob, new Date());
    if (!match || match.url !== chosen.url || match.cv.id !== chosen.cv.id) return "none";
    if (await tx.jobDismissal.findUnique({ where: { userId_jobId: { userId, jobId: freshJob.id } } })) return "none";
    if (await tx.application.findFirst({ where: { userId, OR: [
      { status: "assisted_draft" }, { jobId: freshJob.id },
      { job: { source: "recruitee", OR: [{ externalId: freshJob.externalId }, { url: { in: [match.url, match.url + "/"] } }] } },
    ] }, select: { id: true } })) return "none";
    const packet: AssistedPacket = { version: 1, kind: "assisted", state: "draft", url: match.url,
      ...captured, cvId: match.cv.id, cvName: match.cv.originalFilename, cover: "", answers: {} };
    await tx.application.create({ data: {
      userId, jobId: freshJob.id, portal: "assisted_recruitee", status: "assisted_draft", sendStatus: "needs_user",
      submitConfirmation: "NOT_SUBMITTED", atsScore: match.score, suggestionsJson: JSON.stringify(packet),
      errorMessage: "Domande richieste dal datore di lavoro: rivedi e completa la candidatura. Nessun invio effettuato.",
    } });
    return "prepared";
  }, { timeout: 5000 });
  count(stats,result==="prepared"?"prepared":result==="deferred"?"deferred":"concurrent_change");
  return result;
}
