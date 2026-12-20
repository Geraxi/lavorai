import * as cataloguePolicy from "../src/lib/job-catalogue-policy";
import * as providerPolicy from "../src/lib/application-provider-policy";
/**
 * Queue drain: claim only sendable rows, park quota/consent,
 * multi-claim without double-send, capped attempts. No network, no real DB.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as rollout from "../src/lib/application-rollout";
import * as continuation from "../src/lib/application-answer-continuation";
import * as paidPriority from "../src/lib/paid-priority";
import * as skipHosts from "../src/lib/ats-skip-hosts";
import * as drainLimits from "../src/lib/drain-limits";
import * as sendability from "../src/lib/queue-sendability";
import * as billing from "../src/lib/billing";
import { heldMessage } from "../src/lib/application-worker-gates";
import { JOB_LIVENESS_UNKNOWN_HELD_MESSAGE } from "../src/lib/job-liveness";
import * as applicationLease from "../src/lib/application-lease";
import * as recoveryRelease from "../src/lib/application-recovery-release";
import { attachMemoryRelease } from "../src/lib/application-recovery-release";
import * as uncertainSubmission from "../src/lib/uncertain-submission";
import * as recruiterEmailFallback from "../src/lib/recruiter-email-fallback";

process.env.APPLICATION_SENDING_MODE = "automatic";
process.env.APPLICATION_ROLLOUT_START_AT = new Date(Date.now() - 3_600_000).toISOString();
delete process.env.DRAIN_QUEUE_BATCH;
delete process.env.DRAIN_MAX_ATTEMPTS;
delete process.env.ATS_SKIP_HOSTS;
delete process.env.FREE_WEEKLY_APPLY_QUOTA;
delete process.env.APPLICATIONS_PAUSED;

const start = new Date(process.env.APPLICATION_ROLLOUT_START_AT);
const freshAt = new Date(+start + 60_000);
const now = new Date();

function load(path: string, extra: Record<string, unknown> = {}) {
  const dependencies: Record<string, unknown> = {
    "./application-provider-policy": providerPolicy,
    "@/lib/job-catalogue-policy": cataloguePolicy,
    "@/lib/application-rollout": rollout,
    "@/lib/application-pause": { applicationsPaused: () => process.env.APPLICATIONS_PAUSED === "true" },
    "@/lib/application-answer-continuation": continuation,
    "./application-answer-continuation": continuation,
    "@/lib/paid-priority": paidPriority,
    "@/lib/drain-limits": drainLimits,
    "@/lib/queue-sendability": sendability,
    "@/lib/ats-skip-hosts": skipHosts,
    "@/lib/billing": billing,
    "@/lib/application-lease": applicationLease,
    "@/lib/application-recovery-release": recoveryRelease,
    "@/lib/uncertain-submission": uncertainSubmission,
    "@/lib/recruiter-email-fallback": recruiterEmailFallback,
    "@/lib/application-worker-gates": { heldMessage, hasPotentialSubmission: (row: any) => !!(row.submitStartedAt || row.submittedAt || row.submittedVia || row.viewedAt || row.lastReplyAt || row.replyCount || row.userStatus || row.canaryLog || row.answersUsedJson || (row.submitConfirmation && !["NOT_SUBMITTED", "DRY_RUN", "JOB_CLOSED"].includes(row.submitConfirmation))) },
    "@/lib/job-liveness": { JOB_LIVENESS_UNKNOWN_HELD_MESSAGE },
    "@/lib/held-application-release": extra["@/lib/held-application-release"] ?? { releaseUnverifiableLivenessHolds: async () => 0 },
    "@/lib/db": extra["@/lib/db"] ?? { prisma: {} },
    "@/lib/application-claim": extra["@/lib/application-claim"] ?? {},
    "@/lib/application-worker": extra["@/lib/application-worker"] ?? { processApplication: async () => {} },
    "@/lib/queue-drain": extra["@/lib/queue-drain"] ?? {},
    "@/lib/deployed-version": { deployedAppVersion: () => "test-sha" },
    ...extra,
  };
  const module = { exports: {} as Record<string, unknown> };
  const code = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(code, {
    module, exports: module.exports, Date, Map, Set, URL, console,
    process: { env: process.env },
    require: (name: string) => {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency ${name} in ${path}`);
      return dependencies[name];
    },
  }, { filename: path });
  return module.exports as Record<string, any>;
}

function match(value: any, condition: any): boolean {
  if (condition === null || typeof condition !== "object" || condition instanceof Date) {
    return value instanceof Date && condition instanceof Date ? +value === +condition : value === condition;
  }
  return Object.entries(condition).every(([key, expected]: [string, any]) => {
    if (key === "gt") return value != null && +value > +expected;
    if (key === "gte") return value != null && +value >= +expected;
    if (key === "lt") return value != null && +value < +expected;
    if (key === "lte") return value != null && +value <= +expected;
    if (key === "in") return expected.includes(value);
    if (key === "notIn") return !expected.includes(value);
    if (key === "not") return expected === null ? value != null : !match(value, expected);
    if (key === "OR") return expected.some((c: any) => match(value, c));
    if (key === "AND") return expected.every((c: any) => match(value, c));
    if (key === "startsWith") return typeof value === "string" && value.startsWith(expected);
    return match(value?.[key], expected);
  });
}

function sendableUser(overrides: Record<string, unknown> = {}) {
  return {
    tier: "pro", email: "paid@example.test", subscriptionStatus: "active",
    createdAt: new Date("2025-01-01"), trialEndsAt: null, trialGraceEndsAt: null,
    currentPeriodEnd: new Date(+now + 30 * 86400_000), pausedUntil: null, suspendedAt: null,
    emailVerified: freshAt, privacyConsentAt: freshAt,
    preferences: { autoApplyMode: "auto" },
    ...overrides,
  };
}

function freeUser(overrides: Record<string, unknown> = {}) {
  return sendableUser({
    tier: "free", email: "free@example.test", subscriptionStatus: null,
    createdAt: new Date("2025-01-01"), currentPeriodEnd: null, ...overrides,
  });
}

function row(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id, userId: "paid", status: "queued", createdAt: freshAt, consentGrantedAt: freshAt,
    answerContinuationJson: null, retryCount: 0, startedAt: null, leaseToken: null, leaseExpiresAt: null,
    submitStartedAt: null, completedAt: null,
    submittedAt: null, submittedVia: null, submitConfirmation: null, canaryLog: null,
    answersUsedJson: null, viewedAt: null, lastReplyAt: null, replyCount: 0, userStatus: null,
    errorMessage: null, job: { url: `https://boards.greenhouse.io/acme/jobs/${id}`, recruiterEmail: null },
    user: sendableUser(),
    ...overrides,
  };
}

function database(initial: ReturnType<typeof row>[]) {
  const rows = structuredClone(initial);
  let reads = 0, writes = 0;
  const application = {
    findUnique: async ({ where }: any) => { reads++; return structuredClone(rows.find((r) => match(r, where)) ?? null); },
    findMany: async ({ where, take }: any) => {
      reads++;
      return structuredClone(rows.filter((r) => match(r, where)).slice(0, take ?? 1000));
    },
    updateMany: async ({ where, data }: any) => {
      const matches = rows.filter((r) => match(r, where));
      for (const r of matches) Object.assign(r, data);
      writes += matches.length;
      return { count: matches.length };
    },
  };
  return { rows, prisma: attachMemoryRelease({ application }), counts: () => ({ reads, writes }) };
}

// --- unit: skip list & limits ---
assert.deepEqual(skipHosts.skipPortalHosts({}), [...skipHosts.DEFAULT_SKIP_PORTAL_HOSTS]);
assert.equal(skipHosts.isSkippedPortalUrl("https://jobs.ashbyhq.com/acme/uuid"), true);
assert.equal(skipHosts.isSkippedPortalUrl("https://boards.greenhouse.io/acme/jobs/1"), false);
assert.equal(skipHosts.requiresManualAtsHandoff({ url: "https://jobs.ashbyhq.com/acme/x", recruiterEmail: null }), true);
assert.equal(skipHosts.requiresManualAtsHandoff({ url: "https://jobs.ashbyhq.com/acme/x", recruiterEmail: "jobs@acme.com" }), false);
assert.equal(skipHosts.skipPortalHosts({ ATS_SKIP_HOSTS: "captcha.example.com" }).join(","), "captcha.example.com");
assert.deepEqual(skipHosts.skipPortalHosts({ ATS_SKIP_HOSTS: "" }), []);
assert.ok(skipHosts.jobDeliveryPriority({ url: "https://boards.greenhouse.io/a/jobs/1", recruiterEmail: "a@b.com" })
  > skipHosts.jobDeliveryPriority({ url: "https://jobs.ashbyhq.com/a/x", recruiterEmail: null }));
assert.equal(drainLimits.drainQueueBatch({}), 5);
assert.equal(drainLimits.drainQueueBatch({ DRAIN_QUEUE_BATCH: "8" }), 8);
assert.equal(drainLimits.maxDrainAttempts({}), 3);
assert.equal(drainLimits.drainProcessConcurrency({ WORKER_CONCURRENCY: "1", DRAIN_QUEUE_BATCH: "5" }), 1);

// --- unit: sendability ---
assert.equal(sendability.queuedUserBlockReason(sendableUser(), freshAt, now), null);
assert.equal(sendability.queuedUserBlockReason(sendableUser({ privacyConsentAt: null }), freshAt, now), "privacy_consent_missing");
assert.equal(sendability.queuedUserBlockReason(sendableUser({ emailVerified: null }), freshAt, now), "email_verification_missing");
assert.equal(sendability.weeklyQuotaBlockReason(freeUser(), 5, now), "free_weekly_quota_reached");
assert.equal(sendability.weeklyQuotaBlockReason(freeUser(), 4, now), null);
assert.equal(sendability.weeklyQuotaBlockReason(sendableUser(), 99, now), null);
assert.equal(sendability.isQueuedRowSendable(row("ok")), true);
assert.equal(sendability.isQueuedRowSendable(row("ashby", {
  job: { url: "https://jobs.ashbyhq.com/acme/uuid", recruiterEmail: null },
})), false, "Skip-list rows are not auto-sendable before approval");
assert.equal(sendability.isQueuedRowSendable(row("ashby-email", {
  job: { url: "https://jobs.ashbyhq.com/acme/uuid", recruiterEmail: "jobs@acme.com" },
})), false, "A recorded inbox does not send until recruiter-email fallback is enabled");
assert.equal(sendability.skipListBlocksAutoSend(
  { url: "https://jobs.ashbyhq.com/acme/uuid", recruiterEmail: "talent@acme.com" },
  { RECRUITER_EMAIL_FALLBACK_ENABLED: "on" },
), false);
assert.equal(sendability.skipListBlocksAutoSend(
  { url: "https://jobs.ashbyhq.com/acme/uuid", recruiterEmail: null },
  { RECRUITER_EMAIL_FALLBACK_ENABLED: "on" },
), true);

async function testClaimSelection() {
  const blocked = row("blocked", { userId: "free", user: freeUser({ privacyConsentAt: null }), createdAt: new Date(+freshAt - 10_000) });
  const quota = row("quota", { userId: "free2", user: freeUser(), createdAt: new Date(+freshAt - 5_000) });
  const sendable = row("sendable", { userId: "paid", createdAt: freshAt });
  const ashby = row("ashby", {
    userId: "paid2", createdAt: new Date(+freshAt + 1_000),
    job: { url: "https://jobs.ashbyhq.com/acme/uuid", recruiterEmail: null },
    user: sendableUser({ email: "paid2@example.test" }),
  });
  const used = row("used", {
    id: "used", userId: "free2", status: "success", createdAt: now, submittedAt: now,
    startedAt: now, user: freeUser(), job: { url: "https://boards.greenhouse.io/acme/jobs/used", recruiterEmail: null },
  });
  // 5 successes already in the window for free2 → quota row is unsendable
  const extras = Array.from({ length: 5 }, (_, i) => row(`used-${i}`, {
    userId: "free2", status: "success", createdAt: now, submittedAt: now, startedAt: now,
    user: freeUser(), job: { url: `https://boards.greenhouse.io/acme/jobs/u${i}`, recruiterEmail: null },
  }));
  const db = database([blocked, quota, sendable, ashby, used, ...extras]);
  const claims = load("src/lib/application-claim.ts", { "@/lib/db": { prisma: db.prisma } });
  const ids = await claims.findClaimableQueued(10);
  assert.equal(Array.from(ids).join(","), "sendable", "Claim selection skips consent/quota/skip-list blocks");
  assert.equal(db.counts().writes, 0, "findClaimableQueued stays read-only");
}

async function testParkUnsendable() {
  const blocked = row("blocked", { userId: "no-consent", user: sendableUser({ privacyConsentAt: null }) });
  const ashby = row("ashby", { job: { url: "https://jobs.ashbyhq.com/acme/uuid", recruiterEmail: null } });
  const sendable = row("sendable");
  const db = database([blocked, ashby, sendable]);
  const drain = load("src/lib/queue-drain.ts", { "@/lib/db": { prisma: db.prisma } });
  const parked = await drain.parkUnsendableQueued({ db: db.prisma, now });
  assert.equal(parked.blockedByReason.privacy_consent_missing, 1);
  assert.equal(parked.handoff ?? 0, 1, "Skip-list rows are parked as manual handoffs");
  const held = db.rows.find((r) => r.id === "blocked")!;
  assert.equal(held.status, "needs_user");
  assert.equal(held.sendStatus, "needs_user");
  assert.equal(held.sendFailureReason, "privacy_consent_missing");
  assert.ok(held.startedAt, "consent hold stamps startedAt so it is not re-claimed");
  assert.equal(held.errorMessage, heldMessage("privacy_consent_missing"));
  const ashbyRow = db.rows.find((r) => r.id === "ashby")!;
  assert.equal(ashbyRow.status, "ready_to_apply");
  assert.equal(ashbyRow.errorMessage, skipHosts.SKIPPED_ATS_MANUAL_MESSAGE);
  assert.equal(ashbyRow.startedAt, null);
  assert.equal(db.rows.find((r) => r.id === "sendable")!.startedAt, null);
}

async function testMultiClaimNoDoubleSend() {
  const a = row("a");
  const b = row("b", { createdAt: new Date(+freshAt + 1_000) });
  const db = database([a, b]);
  const claims = load("src/lib/application-claim.ts", { "@/lib/db": { prisma: db.prisma } });
  const ids = await claims.findClaimableQueued(5);
  assert.equal([...ids].sort().join(","), "a,b");
  const results = await Promise.all([
    claims.claimApplication("a"), claims.claimApplication("a"),
    claims.claimApplication("b"), claims.claimApplication("b"),
  ]);
  assert.equal(results.filter(Boolean).length, 2, "Each row is claimed exactly once");
  assert.ok(db.rows.every((r) => r.startedAt), "Both claimed rows have an owner token");
  assert.ok(db.rows.every((r) => typeof r.leaseToken === "string" && r.leaseExpiresAt instanceof Date), "Claim issues a live lease");
}

async function testDrainBatchAndSummary() {
  process.env.DRAIN_QUEUE_BATCH = "5";
  const apps = ["p1", "p2", "p3", "p4", "p5"].map((id, i) => row(id, { createdAt: new Date(+freshAt + i * 1000) }));
  const blocked = row("no-privacy", {
    userId: "blocked", createdAt: new Date(+freshAt - 1000),
    user: sendableUser({ privacyConsentAt: null, email: "blocked@example.test" }),
  });
  const db = database([blocked, ...apps]);
  const processed: string[] = [];
  const drain = load("src/lib/queue-drain.ts", {
    "@/lib/db": { prisma: db.prisma },
    "@/lib/application-claim": {
      findClaimableQueued: async (limit: number) => db.rows
        .filter((r) => r.status === "queued" && r.startedAt == null && r.user?.privacyConsentAt)
        .sort((x, y) => +x.createdAt - +y.createdAt)
        .slice(0, limit)
        .map((r) => r.id),
      claimApplication: async (id: string) => {
        const r = db.rows.find((x) => x.id === id);
        if (!r || r.startedAt) return false;
        r.startedAt = new Date();
        return true;
      },
    },
    "@/lib/application-worker": {
      processApplication: async (id: string) => {
        processed.push(id);
        const r = db.rows.find((x) => x.id === id)!;
        r.status = "success";
        r.submitConfirmation = "DETECTED_THANK_YOU";
        r.submittedVia = id === "p1" ? "email_recruiter" : "portal_greenhouse";
      },
    },
  });
  const summary = await drain.drainQueuedApplications({
    now, startedMs: Date.now(), maxDurationMs: 300_000, db: db.prisma,
  });
  assert.equal(summary.parked, 1);
  assert.equal(summary.blockedByReason.privacy_consent_missing, 1);
  assert.equal(summary.claimed, 5);
  assert.equal(summary.attempted, 5);
  assert.equal(summary.accepted, 5);
  assert.equal(summary.sent, 5);
  assert.equal(summary.emailSent, 1);
  assert.equal(summary.portalSent, 4);
  assert.equal(summary.awaitingAction, 0);
  assert.equal(summary.deployedVersion, "test-sha");
  assert.equal([...processed].sort().join(","), "p1,p2,p3,p4,p5");
  delete process.env.DRAIN_QUEUE_BATCH;
}

async function testAttemptCap() {
  process.env.DRAIN_MAX_ATTEMPTS = "3";
  const app = row("bounce");
  const db = database([app]);
  const drain = load("src/lib/queue-drain.ts", { "@/lib/db": { prisma: db.prisma } });
  assert.equal(await drain.incrementDrainAttempt("bounce", "page_error", { db: db.prisma, now }), "retry");
  assert.equal(db.rows[0].retryCount, 1);
  assert.equal(db.rows[0].status, "queued");
  assert.equal(await drain.incrementDrainAttempt("bounce", "page_error", { db: db.prisma, now }), "retry");
  assert.equal(await drain.incrementDrainAttempt("bounce", "page_error", { db: db.prisma, now }), "exhausted");
  assert.equal(db.rows[0].status, "ready_to_apply");
  assert.equal(db.rows[0].retryCount, 3);
  assert.match(db.rows[0].errorMessage, /dopo 3 tentativi/);
  assert.equal(rollout.rolloutApplicationIneligibility(db.rows[0], now), "rollout_retry_blocked");
  delete process.env.DRAIN_MAX_ATTEMPTS;
}

async function testClassifyDrainOutcome() {
  const drain = load("src/lib/queue-drain.ts");
  assert.equal(drain.classifyDrainOutcome({
    status: "needs_answers", errorMessage: null, submitConfirmation: "NEEDS_ANSWERS",
  }), "needsAnswers");
  assert.equal(drain.classifyDrainOutcome({
    status: "ready_to_apply", errorMessage: null, submitConfirmation: "CAPTCHA",
  }), "handoff");
  assert.equal(drain.classifyDrainOutcome({
    status: "ready_to_apply", errorMessage: skipHosts.SKIPPED_ATS_MANUAL_MESSAGE, submitConfirmation: null,
  }), "handoff");
  assert.equal(drain.classifyDrainOutcome({
    status: "queued", errorMessage: JOB_LIVENESS_UNKNOWN_HELD_MESSAGE, submitConfirmation: "NOT_SUBMITTED",
  }), "held");
  assert.equal(drain.classifyDrainOutcome({
    status: "needs_user", errorMessage: heldMessage("privacy_consent_missing"), submitConfirmation: null,
  }), "blocked");
  assert.equal(drain.classifyDrainOutcome({
    status: "success", errorMessage: null, submitConfirmation: "DETECTED_THANK_YOU",
  }), "sent");
  assert.equal(drain.classifyDrainOutcome({
    status: "failed", errorMessage: "boom", submitConfirmation: null,
  }), "failed");
  const cases = [
    [{ status: "failed", errorMessage: "do-not-export example@example.test raw provider error", submitConfirmation: null, sendFailureReason: "arbitrary_external_text" }, "failed_reason_unspecified"],
    [{ status: "failed", errorMessage: null, submitConfirmation: "JOB_CLOSED" }, "job_closed"],
    [{ status: "ready_to_apply", errorMessage: null, submitConfirmation: "UNCONFIRMED" }, "submission_unconfirmed"],
    [{ status: "failed", errorMessage: null, submitConfirmation: null, sendFailureReason: "portal_rejected_not_sent" }, "portal_not_sent"],
    [{ status: "ready_to_apply", errorMessage: skipHosts.SKIPPED_ATS_MANUAL_MESSAGE, submitConfirmation: null }, "portal_manual_only"],
    [{ status: "queued", errorMessage: JOB_LIVENESS_UNKNOWN_HELD_MESSAGE, submitConfirmation: "NOT_SUBMITTED" }, "liveness_not_verified"],
    [{ status: "needs_answers", errorMessage: null, submitConfirmation: "NEEDS_ANSWERS" }, "needs_answers"],
    [{ status: "needs_user", errorMessage: heldMessage("privacy_consent_missing"), submitConfirmation: null }, "privacy_consent_missing"],
    [{ status: "success", errorMessage: null, submitConfirmation: "DETECTED_THANK_YOU" }, null],
  ] as const;
  for (const [result, reason] of cases) assert.equal(drain.safeDrainNonDeliveryReason(result, drain.classifyDrainOutcome(result)), reason);

}

async function testDrainStopsWhenBelowPerRowBudget() {
  process.env.DRAIN_QUEUE_BATCH = "5";
  process.env.DRAIN_PER_ROW_BUDGET_MS = "90000";
  process.env.WORKER_CONCURRENCY = "1";
  const apps = ["p1", "p2", "p3"].map((id, i) => row(id, { createdAt: new Date(+freshAt + i * 1000) }));
  const db = database(apps);
  const processed: string[] = [];
  let nowMs = 1_000_000;
  const DateNow = Date.now;
  Date.now = () => nowMs;
  try {
    const drain = load("src/lib/queue-drain.ts", {
      "@/lib/db": { prisma: db.prisma },
      "@/lib/application-claim": {
        findClaimableQueued: async (limit: number) => db.rows
          .filter((r) => r.status === "queued" && r.startedAt == null)
          .sort((x, y) => +x.createdAt - +y.createdAt)
          .slice(0, limit)
          .map((r) => r.id),
        claimApplication: async (id: string) => {
          const r = db.rows.find((x) => x.id === id);
          if (!r || r.startedAt) return false;
          r.startedAt = new Date();
          return true;
        },
      },
      "@/lib/application-worker": {
        processApplication: async (id: string) => {
          processed.push(id);
          nowMs += 50_000;
          const r = db.rows.find((x) => x.id === id)!;
          r.status = "success";
          r.submitConfirmation = "DETECTED_THANK_YOU";
        },
      },
    });
    const summary = await drain.drainQueuedApplications({
      now, startedMs: nowMs, maxDurationMs: 100_000, db: db.prisma,
    });
    assert.equal(summary.claimed, 1, "Only the first row fits the per-row budget");
    assert.equal(summary.sent, 1);
    assert.deepEqual(processed, ["p1"]);
    assert.equal(db.rows.filter((r) => r.startedAt).length, 1);
  } finally {
    Date.now = DateNow;
    delete process.env.DRAIN_QUEUE_BATCH;
    delete process.env.DRAIN_PER_ROW_BUDGET_MS;
    delete process.env.WORKER_CONCURRENCY;
  }
}

async function testDrainSummaryBuckets() {
  process.env.DRAIN_QUEUE_BATCH = "5";
  const needs = row("needs");
  const captcha = row("captcha", { createdAt: new Date(+freshAt + 1) });
  const held = row("held", { createdAt: new Date(+freshAt + 2) });
  const db = database([needs, captcha, held]);
  const drain = load("src/lib/queue-drain.ts", {
    "@/lib/db": { prisma: db.prisma },
    "@/lib/application-claim": {
      findClaimableQueued: async () => ["needs", "captcha", "held"],
      claimApplication: async (id: string) => {
        const r = db.rows.find((x) => x.id === id);
        if (!r || r.startedAt) return false;
        r.startedAt = new Date();
        return true;
      },
    },
    "@/lib/application-worker": {
      processApplication: async (id: string) => {
        const r = db.rows.find((x) => x.id === id)!;
        if (id === "needs") { r.status = "needs_answers"; r.submitConfirmation = "NEEDS_ANSWERS"; }
        if (id === "captcha") { r.status = "ready_to_apply"; r.submitConfirmation = "CAPTCHA"; }
        if (id === "held") { r.status = "queued"; r.errorMessage = JOB_LIVENESS_UNKNOWN_HELD_MESSAGE; r.submitConfirmation = "NOT_SUBMITTED"; }
      },
    },
  });
  const summary = await drain.drainQueuedApplications({
    now, startedMs: Date.now(), maxDurationMs: 300_000, db: db.prisma,
  });
  assert.equal(summary.claimed, 3);
  assert.equal(summary.needsAnswers, 1);
  assert.equal(summary.handoff, 1);
  assert.equal(summary.held, 1);
  assert.deepEqual({ ...summary.nonDeliveryReasons }, { needs_answers: 1, captcha_manual: 1, liveness_not_verified: 1 });
  assert.equal(summary.failed, 0);
  delete process.env.DRAIN_QUEUE_BATCH;
}

async function testExpiredQueuedClaimRecovery() {
  process.env.APPLICATION_RECOVERY_RELEASE = "expired";
  const stale = new Date(Date.now() - 25 * 60_000);
  const recent = new Date();
  const historical = new Date(+start - 1);
  const held = row("held-quota", {
    startedAt: stale,
    errorMessage: heldMessage("free_weekly_quota_reached"),
  });
  const continuation = row("continuation", {
    startedAt: stale,
    answerContinuationJson: "{}",
    submitConfirmation: "NOT_SUBMITTED",
  });
  const evidenced = row("evidenced", {
    startedAt: stale,
    canaryLog: '{"submitHttpStatus":200}',
  });
  const freshClaim = row("fresh-claim", {
    startedAt: recent,
    leaseToken: "live-token",
    leaseExpiresAt: new Date(Date.now() + 10 * 60_000),
  });
  const oldRow = row("historical", { createdAt: historical, startedAt: stale });
  const expired = row("expired", { startedAt: stale, retryCount: 0 });
  const almostOut = row("last-try", { startedAt: stale, retryCount: 2 });
  const db = database([held, continuation, evidenced, freshClaim, oldRow, expired, almostOut]);
  const claims = load("src/lib/application-claim.ts", { "@/lib/db": { prisma: db.prisma } });
  const recovered = await claims.recoverStuckApplications();
  assert.equal(recovered, 3, "expired lease, last-try, and evidenced row");
  assert.equal(db.rows.find((r) => r.id === "expired")!.startedAt, null, "lease released");
  assert.equal(db.rows.find((r) => r.id === "expired")!.status, "queued");
  assert.equal(db.rows.find((r) => r.id === "expired")!.retryCount, 1);
  assert.match(db.rows.find((r) => r.id === "expired")!.errorMessage, /presa in carico scaduta/);
  assert.equal(db.rows.find((r) => r.id === "last-try")!.status, "ready_to_apply", "bounded attempts become awaiting-action");
  assert.equal(db.rows.find((r) => r.id === "last-try")!.retryCount, 3);
  assert.match(db.rows.find((r) => r.id === "last-try")!.errorMessage, /Nessun nuovo tentativo automatico/);
  assert.equal(db.rows.find((r) => r.id === "evidenced")!.status, "ready_to_apply");
  assert.equal(db.rows.find((r) => r.id === "evidenced")!.submitConfirmation, "UNCONFIRMED", "evidence is not replayed");
  assert.ok(db.rows.find((r) => r.id === "held-quota")!.startedAt, "quota holds stay held");
  assert.equal(+db.rows.find((r) => r.id === "continuation")!.startedAt!, +stale);
  assert.ok(db.rows.find((r) => r.id === "fresh-claim")!.startedAt);
  assert.equal(db.rows.find((r) => r.id === "fresh-claim")!.leaseToken, "live-token", "live lease is not stolen");
  assert.equal(+db.rows.find((r) => r.id === "historical")!.startedAt!, +stale, "pre-cutoff rows stay frozen");
  assert.equal(db.rows.length, 7, "recovery never inserts a duplicate application");

  const again = await claims.recoverStuckApplications();
  assert.equal(again, 0, "idempotent: released and exhausted rows are not recovered twice");
  assert.equal(db.rows.filter((r) => r.id === "expired").length, 1);

  let drainRecoveries = 0;
  const drain = load("src/lib/queue-drain.ts", {
    "@/lib/db": { prisma: db.prisma },
    "@/lib/application-claim": {
      recoverStuckApplications: async () => { drainRecoveries += 1; return 0; },
      findClaimableQueued: async () => [],
      claimApplication: async () => false,
    },
  });
  await drain.drainQueuedApplications({
    now, startedMs: Date.now(), maxDurationMs: 300_000, db: db.prisma,
  });
  assert.equal(drainRecoveries, 1, "drain releases expired queued claims before claiming");
  delete process.env.APPLICATION_RECOVERY_RELEASE;
}

async function testSkipListEmailPreferred() {
  assert.equal(skipHosts.compareJobsForAutoApply(
    { url: "https://jobs.ashbyhq.com/a/1", recruiterEmail: "jobs@a.com" },
    { url: "https://boards.greenhouse.io/a/jobs/1", recruiterEmail: null },
  ) < 0, true, "recruiter email outranks a captcha-free form");
  assert.ok(skipHosts.jobDeliveryPriority({ url: "https://jobs.lever.co/a/1", recruiterEmail: null })
    > skipHosts.jobDeliveryPriority({ url: "https://jobs.ashbyhq.com/a/1", recruiterEmail: null }));
  // Recruitee (the only portal with verified receipts) ranks ahead of other
  // captcha-free portals, but never ahead of a published recruiter inbox.
  const recruitee = { url: "https://acme.recruitee.com/o/designer", recruiterEmail: null };
  for (const other of ["https://boards.greenhouse.io/a/jobs/1", "https://jobs.lever.co/a/1", "https://apply.workable.com/a/j/ABC/"]) {
    assert.ok(skipHosts.compareJobsForAutoApply(recruitee, { url: other, recruiterEmail: null }) < 0, other);
  }
  assert.ok(skipHosts.compareJobsForAutoApply(recruitee, { url: "https://boards.greenhouse.io/a/jobs/1", recruiterEmail: "jobs@a.com" }) > 0);
  // Simple-form Recruitee outranks questionnaire Recruitee for scarce auto-apply slots.
  const standard = { url: "https://affideaitaly.recruitee.com/o/nurse", recruiterEmail: null, applicationFormCapability: "standard" };
  const questions = { url: "https://affideaitaly.recruitee.com/o/admin", recruiterEmail: null, applicationFormCapability: "questions" };
  assert.ok(skipHosts.compareJobsForAutoApply(standard, questions) < 0);
  assert.ok(skipHosts.jobDeliveryPriority(standard) > skipHosts.jobDeliveryPriority(questions));
}

(async () => {
  await testClaimSelection();
  await testParkUnsendable();
  await testMultiClaimNoDoubleSend();
  await testDrainBatchAndSummary();
  await testAttemptCap();
  await testClassifyDrainOutcome();
  await testDrainStopsWhenBelowPerRowBudget();
  await testDrainSummaryBuckets();
  await testExpiredQueuedClaimRecovery();
  await testSkipListEmailPreferred();
  console.log("queue drain: ok");
})().catch((err) => { console.error(err); process.exitCode = 1; });
