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

function reviewMatch(owner: Owner, job: Job, now: Date) {
  if (!eligibleOwner(owner, now) || !providerOfferAllowed(job.url) || job.applicationFormCapability !== "questions") return null;
  const p = owner.preferences;
  const roles = parsePreferenceList(p.rolesJson) ?? [];
  const locations = parsePreferenceList(p.locationsJson) ?? [];
  const opportunity = assistedOpportunity(job, { ...p, roles, locations, seniority: owner.seniority, avoidCompanies: owner.avoidCompanies }, now);
  if (!opportunity) return null;
  // Avoid reviving a paused/completed search round. Legacy accounts with no
  // matching round still use their explicit saved role preferences.
  const relevant = owner.applicationSessions.filter(s => titleMatchesAnyRole(job.title, [s.title ?? s.label], owner.seniority));
  if (relevant.length && !relevant.some(s => ["active", "auto"].includes(s.status) && !s.completedAt && s.sentCount < s.targetCount)) return null;
  const profile = rowToProfile({ ...owner.cvProfile, firstName: "", lastName: "", email: "", phone: "", city: "", educationJson: "[]", languagesJson: "[]", linksJson: "[]" });
  if (!profileHasMatcherContent(profile)) return null;
  const score = quickMatchScore(profile, `${job.title}\n${job.company ?? ""}\n${job.description}`);
  if (score === 100 || score < Math.max(0, p.matchMin)) return null;
  return { score, url: opportunity.url, cv: owner.cvDocuments[0] };
}

export async function preparePaidAssistedReview(db: PrismaClient, userId: string, deadline: number,
  readForm: typeof readAssistedForm = readAssistedForm): Promise<"prepared" | "none" | "deferred"> {
  if (!assistedReviewEnabled() || applicationsPaused() || automaticApplicationsBlocked() || Date.now() + FORM_BUDGET_MS >= deadline) return "deferred";
  const now = new Date();
  const owner = await db.user.findUnique({ where: { id: userId }, select: ownerSelect });
  if (!eligibleOwner(owner, now)) return "none";
  const existing = await db.application.findFirst({ where: { userId, status: "assisted_draft" }, select: { id: true } });
  if (existing) return "none";
  const roles = parsePreferenceList(owner.preferences.rolesJson) ?? [];
  const groups = paidRoleTitleTokenGroups(roles);
  if (!groups.length) return "none";
  const jobs = await db.job.findMany({ where: {
    source: "recruitee", closedAt: null, applicationFormCapability: "questions",
    publicationVerifiedAt: { gte: new Date(+now - PUBLICATION_FRESH_MS), lte: now },
    applications: { none: { userId } }, dismissals: { none: { userId } },
    OR: groups.map(tokens => ({ AND: tokens.map(token => titleTokenWhere(token, true) as Prisma.JobWhereInput) })),
  }, orderBy: [{ publicationVerifiedAt: "desc" }, { id: "asc" }], take: PAID_REVIEW_POOL_LIMIT });
  const ranked = jobs.flatMap(job => { const match = reviewMatch(owner, job, now); return match ? [{ job, ...match }] : []; })
    .sort((a, b) => b.score - a.score || a.job.id.localeCompare(b.job.id));
  const selected = ranked[0];
  if (!selected || Date.now() + FORM_BUDGET_MS >= deadline) return selected ? "deferred" : "none";
  // Only public form schema is requested, never CV, answers or identity.
  const snapshot = await readForm(selected.url, selected.job.externalId).catch(() => null);
  if (!snapshot || !snapshot.questions.some(q => q.required) || snapshot.questions.some(q => q.required && q.unsupported)) return "none";
  return db.$transaction(async tx => {
    // Same owner serialization as the assisted workspace, plus current account,
    // current posting, and existing-app checks before committing the draft.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${userId}))`;
    if (!assistedReviewEnabled() || applicationsPaused() || automaticApplicationsBlocked()) return "deferred";
    const freshOwner = await tx.user.findUnique({ where: { id: userId }, select: ownerSelect });
    const freshJob = await tx.job.findUnique({ where: { id: selected.job.id } });
    if (!freshOwner || !freshJob || freshJob.externalId !== selected.job.externalId) return "none";
    const match = reviewMatch(freshOwner, freshJob, new Date());
    if (!match || match.url !== selected.url || match.cv.id !== selected.cv.id) return "none";
    if (await tx.jobDismissal.findUnique({ where: { userId_jobId: { userId, jobId: freshJob.id } } })) return "none";
    if (await tx.application.findFirst({ where: { userId, OR: [
      { status: "assisted_draft" }, { jobId: freshJob.id },
      { job: { source: "recruitee", OR: [{ externalId: freshJob.externalId }, { url: { in: [match.url, match.url + "/"] } }] } },
    ] }, select: { id: true } })) return "none";
    const packet: AssistedPacket = { version: 1, kind: "assisted", state: "draft", url: match.url,
      ...snapshot, cvId: match.cv.id, cvName: match.cv.originalFilename, cover: "", answers: {} };
    await tx.application.create({ data: {
      userId, jobId: freshJob.id, portal: "assisted_recruitee", status: "assisted_draft", sendStatus: "needs_user",
      submitConfirmation: "NOT_SUBMITTED", atsScore: match.score, suggestionsJson: JSON.stringify(packet),
      errorMessage: "Domande richieste dal datore di lavoro: rivedi e completa la candidatura. Nessun invio effettuato.",
    } });
    return "prepared";
  }, { timeout: 5000 });
}
