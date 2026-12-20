import * as cataloguePolicy from "../src/lib/job-catalogue-policy";
import * as providerPolicy from "../src/lib/application-provider-policy";
/**
 * Live-test regressions after #91/#92: same-run handoffs must not consume
 * daily / 30d / monthly slots. No network, no real applications.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
function loadModule(path: string, dependencies: Record<string, unknown>, globals: Record<string, unknown> = {}) {
  const output = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} as Record<string, any> };
  vm.runInNewContext(output, {
    module, exports: module.exports,
    require: (id: string) => {
      if (id.endsWith("/application-provider-policy") || id === "./application-provider-policy") return providerPolicy;
      if (id.endsWith("/job-catalogue-policy")) return cataloguePolicy;
      assert.ok(id in dependencies, `Unexpected dependency: ${id}`);
      return dependencies[id];
    },
    console: { log() {}, warn() {}, error() {} }, Date, Map, Set, Uint8Array, URL,
    crypto: { getRandomValues: (bytes: Uint8Array) => bytes.fill(1) },
    ...globals,
  }, { filename: path });
  return module.exports;
}

type Scenario = { jobs?: Array<Record<string, any>>; user?: Record<string, unknown>; heldPrivacyRows?: number; liveness?: (url: string) => Promise<{ state: string; reason: string; checkedAt: Date }> };
async function runCron(opts: Scenario = {}) {
  const created: Array<Record<string, any>> = [];
  const queued: string[] = [];
  const job = (id: string, overrides: Record<string, unknown> = {}) => ({
    id, title: "Product Designer", company: id, location: "Milano",
    remote: false, contractType: "full time", description: "Permanent product design role.",
    salaryMin: 60_000, salaryMax: 70_000, postedAt: new Date("2026-01-01T00:00:00.000Z"),
    url: `https://boards.greenhouse.io/acme/jobs/${id}`, category: "design", ...overrides,
  });
  const jobs = opts.jobs?.map((j) => job(String(j.id), j)) ?? [
    job("ashby-1", { company: "AshbyOne", url: "https://jobs.ashbyhq.com/ashbyone/uuid-1" }),
    job("ashby-2", { company: "AshbyTwo", url: "https://jobs.ashbyhq.com/ashbytwo/uuid-2" }),
    job("gh-1", { company: "GreenOne" }),
    job("gh-2", { company: "GreenTwo" }),
    job("gh-3", { company: "GreenThree" }),
    job("gh-4", { company: "GreenFour" }),
    job("gh-5", { company: "GreenFive" }),
  ];
  const preferences = {
    autoApplyMode: "auto", matchMin: 50, dailyCap: 5, rolesJson: '["Product Designer"]',
    locationsJson: '["Milano"]', salaryMin: 50, employmentType: "employee",
  };
  const user = {
    id: "owner", email: "owner@example.test", tier: "pro_plus", trialEndsAt: null,
    trialGraceEndsAt: null, createdAt: new Date(), avoidCompanies: null,
    preferences, cvProfile: {}, privacyConsentAt: new Date("2026-11-01T00:00:00Z"), ...opts.user,
  };
  const livenessChecked: string[] = [];
  const skip = await import("../src/lib/ats-skip-hosts");
  const prisma = {
    user: { findUnique: async () => user },
    applicationSession: { findMany: async () => [] },
    job: { findMany: async () => jobs, update: async () => ({}) },
    application: {
      count: async (query?: { where?: Record<string, unknown> }) =>
        query?.where?.sendFailureReason === "privacy_consent_missing" ? (opts.heldPrivacyRows ?? 0) : 0,
      groupBy: async () => [], findMany: async () => [],
      findFirst: async (query: { where: { jobId: string } }) => created.find((a) => a.jobId === query.where.jobId) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const app = { id: `app-${created.length}`, ...data };
        created.push(app); return app;
      },
    },
  };
  const preferenceHelpers = loadModule("src/lib/auto-apply-preferences.ts", {
    "@/lib/city-centroids": await import("../src/lib/city-centroids"),
    "@/lib/scrapers/ats-companies": await import("../src/lib/scrapers/ats-companies"),
  });
  const api = loadModule("src/lib/auto-apply-cron.ts", {
    "@/lib/auto-apply-selection": await import("../src/lib/auto-apply-selection"),
    "@/lib/admin": { isTestAccount: () => false },
    "@/lib/ats-skip-hosts": { ...skip, compareJobsForAutoApply: () => 0 },
    "@/lib/skip-list-email-lookup": { lookupPublishedSkipListInbox: async () => null },
    "@/lib/recruiter-email-fallback": { skipListEmailSendDecision: () => ({ ok: false, reason: "recruiter_email_fallback_disabled" }) },
    "@/lib/daily-application-cap": await import("../src/lib/daily-application-cap"),
    "@/lib/paid-priority": { sortByPaidPriority: <T,>(items: readonly T[]) => [...items] },
    "@/lib/application-rollout": { automaticApplicationsBlocked: () => false, historicalRetriesBlocked: () => false },
    "@/lib/application-pause": { applicationsPaused: () => false },
    "@/lib/deployed-version": { deployedAppVersion: () => "test-sha" },
    "@/lib/auto-apply-preferences": preferenceHelpers,
    "@/lib/db": { prisma },
    "@/lib/admin-user-actions": { monthlyQuotaSince: () => new Date(0) },
    "@/lib/cv-profile-types": { rowToProfile: () => ({ experiences: [], skills: [], title: "Product Designer", summary: "" }) },
    "@/lib/match-score": { quickMatchScore: () => 90 },
    "@/lib/application-queue": { enqueueApplication: async (id: string) => queued.push(id) },
    "@/lib/apply-session": { resolveSession: async () => ({ id: "session-test", status: "active" }) },
    "@/lib/billing": {
      dailyApplicationLimit: () => 5, effectiveTier: () => "pro_plus",
      getLimits: () => ({ monthlyApplications: Infinity }),
      isApplicationAccessPaused: () => false, requiresPaymentMethodBeforeApp: () => false, usesFreeWeeklyQuota: () => false, freeWeeklyApplyQuota: () => 5,
      hasPaidOrTrialApplicationAccess: () => true, usesFreeWeeklyQuota: () => false,
    },
    "@/lib/role-match": { titleMatchesAnyRole: () => true },
    "@/lib/auto-apply-roles": await import("../src/lib/auto-apply-roles"),
    "@/lib/scrapers/posting-description": {
      DESCRIPTION_SOURCES: new Set(),
      needsFullDescription: () => false,
      fillMissingDescriptions: async () => [],
    },
    "@/lib/role-query": {
      titleTokenWhere: (await import("../src/lib/role-query")).titleTokenWhere,
      roleTitleTokenGroups: (roles: string[]) => roles.map((r) => r.split(/\s+/).filter((t) => t.length >= 3)),
    },
    "@/lib/auto-apply-self-heal": { runSelfHeal: async () => { throw new Error("Unexpected self-heal"); } },
    "@/lib/auto-apply-liveness-gate": await import("../src/lib/auto-apply-liveness-gate"),
    "@/lib/job-liveness": {
      checkJobUrlLiveness: async (url: string) => { livenessChecked.push(url); return opts.liveness ? opts.liveness(url) : { state: "live", reason: "test", checkedAt: new Date() }; },
      markJobClosed: async () => {},
    },
    "@/lib/conversion-events": { recordConversionEvent: async () => {} },
    "@/lib/analytics": { AnalyticsEvent: { APPLICATION_CREATED: "application_created" } },
    "@/lib/board-apply-resolver": { resolveBoardListingsForRoles: async () => ({ attempted: 0, promoted: 0, existing: 0, unsupported: 0 }) },
    "@/lib/proven-channels": { usesProvenChannelFilter: () => false },
    "@/lib/proven-channel-eligibility": {
      GREENHOUSE_FORM_FETCH_BUDGET: 12,
      buildProvenChannelFactContext: () => ({}),
      evaluateProvenChannelEligibility: async () => { throw new Error("non-pilot must not evaluate proven channels"); },
    },
    "@/lib/recruitee-form-capability": {
      inspectRecruiteeOffer: async () => { throw new Error("unexpected recruitee inspect"); },
    },
    "@/lib/recruitee-catalogue-refresh": {
      maybeRefreshRecruiteeCatalogue: async () => null,
      persistRecruiteeObservation: async () => { throw new Error("unexpected recruitee persist"); },
    },
  });
  const stats = await api.runAutoApplyForUser(user.id);
  return { created, queued, stats, livenessChecked, skip };
}

async function testAshbyExcludedFromAutoApplyPreparation() {
  const { created, queued, stats, livenessChecked } = await runCron();
  const ashby = created.filter((a) => String(a.jobId).startsWith("ashby-"));
  const sendable = created.filter((a) => a.status === "queued");
  assert.equal(ashby.length, 0, "Ashby CAPTCHA boards are not prepared by auto-apply");
  assert.equal(livenessChecked.filter((u) => u.includes("ashbyhq")).length, 0, "no Ashby liveness work");
  assert.equal(stats.skippedManualAts, 0);
  assert.equal(sendable.length, 5, "Daily cap is filled by sendable Greenhouse jobs");
  assert.equal(queued.length, 5);
  assert.equal(stats.applicationsEnqueued, 5);
  assert.deepEqual(sendable.map((a) => a.jobId), ["gh-1", "gh-2", "gh-3", "gh-4", "gh-5"]);
  console.log("live-apply-fixes: Ashby excluded from auto-apply preparation; sendable slots unchanged");
}

/** Ashby must not consume liveness or create rows even when many are in the pool. */
async function testAshbyPoolDoesNotCreateRowsOrLiveness() {
  const ashby = Array.from({ length: 12 }, (_, i) => ({ id: `ashby-${i}`, company: `Ashby${i}`, url: `https://jobs.ashbyhq.com/a${i}/uuid-${i}` }));
  const gh = Array.from({ length: 5 }, (_, i) => ({ id: `gh-${i}`, company: `Green${i}` }));
  const { created, stats, livenessChecked } = await runCron({ jobs: [...ashby, ...gh] });
  assert.equal(created.filter((a) => String(a.jobId).startsWith("ashby-")).length, 0);
  assert.equal(created.filter((a) => a.status === "queued").length, 5);
  assert.equal(stats.applicationsEnqueued, 5);
  assert.equal(livenessChecked.filter((u) => u.includes("ashbyhq")).length, 0);
  console.log("live-apply-fixes: large Ashby pool creates zero rows and zero Ashby liveness checks");
}

async function testClosedJobsStillSkippedWithoutAshbyHandoffs() {
  const previous = process.env.AUTO_APPLY_LIVENESS_MAX_CHECKS;
  process.env.AUTO_APPLY_LIVENESS_MAX_CHECKS = "3";
  const { created, stats } = await runCron({
    jobs: [
      { id: "gh-closed", company: "Closed" },
      { id: "gh-open", company: "Open" },
      { id: "ashby-noise", company: "AshbyNoise", url: "https://jobs.ashbyhq.com/noise/uuid" },
    ],
    liveness: async (url) => ({ state: url.includes("gh-closed") ? "closed" : "live", reason: "test", checkedAt: new Date() }),
  }).finally(() => { if (previous === undefined) delete process.env.AUTO_APPLY_LIVENESS_MAX_CHECKS; else process.env.AUTO_APPLY_LIVENESS_MAX_CHECKS = previous; });
  assert.ok(stats.skippedJobClosed >= 1);
  assert.equal(created.filter((a) => String(a.jobId).startsWith("ashby-")).length, 0);
  assert.ok(!created.some((a) => a.jobId === "gh-closed"), "closed posting never created");
  assert.ok(created.some((a) => a.jobId === "gh-open" && a.status === "queued"));
  console.log("live-apply-fixes: closed Greenhouse skipped; Ashby still not prepared");
}

async function testPrivacyConsentPrecheck() {
  // No consent, nothing held yet: exactly one row (held by the worker until the user decides).
  let run = await runCron({ user: { privacyConsentAt: null } });
  assert.equal(run.created.filter((a) => a.status === "queued").length, 1, "one held row keeps a job waiting and the prompt visible");
  assert.equal(run.stats.skippedPrivacyConsent, 0);
  // Already holding a privacy row: nothing new is created, no liveness/board work is spent.
  run = await runCron({ user: { privacyConsentAt: null }, heldPrivacyRows: 3 });
  assert.equal(run.created.length, 0);
  assert.equal(run.livenessChecked.length, 0);
  assert.equal(run.stats.skippedPrivacyConsent, 1);
  assert.equal(run.stats.blockedByReason.privacy_consent_pending_user, 1);
  // Consent given: unchanged behaviour.
  run = await runCron({ heldPrivacyRows: 3 });
  assert.equal(run.created.filter((a) => a.status === "queued").length, 5);
  // Hybrid users create awaiting_consent rows the user approves; not affected.
  console.log("live-apply-fixes: non-consented auto users never accumulate held rows; consent is never assumed");
}

(async () => {
  await testAshbyExcludedFromAutoApplyPreparation();
  await testAshbyPoolDoesNotCreateRowsOrLiveness();
  await testClosedJobsStillSkippedWithoutAshbyHandoffs();
  await testPrivacyConsentPrecheck();
})().catch((err) => { console.error(err); process.exitCode = 1; });
