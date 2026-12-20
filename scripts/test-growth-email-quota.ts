import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import type { EmailKind, sendWithinQuota } from "../src/lib/email-quota";

const src = ts.transpileModule(readFileSync("src/lib/email-quota.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
function harness(today: number, month: number, growth = 0) {
  let locked = false;
  let unavailable = false;
  let acceptedButLoggingFailed = false;
  let waits = 0;
  let sends = 0;
  const budget = {
    count: async ({ where }: { where: { createdAt: { gte: Date }; kind?: unknown } }) => {
      if (where.kind) return growth;
      const at = where.createdAt.gte;
      assert.equal(at.getUTCHours(), 0);
      assert.equal(at.getUTCMinutes(), 0);
      const isDay = at.getTime() === Date.UTC(2026, 11, 17);
      return isDay ? today : month;
    },
    create: async () => { today++; month++; },
  };
  const tx = {
    emailLog: { ...budget, create: async () => {
      if (acceptedButLoggingFailed) throw new Error("test log write failure");
      growth++; today++; month++;
    } },
    $queryRaw: async () => [{ locked: !locked }],
  };
  const prisma = {
    emailLog: budget,
    $transaction: async (cb: (tx: unknown) => Promise<unknown>) => {
      if (unavailable) throw new Error("test database unavailable");
      return cb(tx);
    },
  };
  const mocks: Record<string, unknown> = {
    "@/lib/application-pause": { applicationsPaused: () => false },
    "@/lib/db": { prisma },
    "@/lib/user-notification-guard": { isScheduledUserNotificationKind: () => false },
  };
  const exports = {} as { sendWithinQuota: typeof sendWithinQuota };
  class FixedDate extends Date {
    constructor() { super("2026-12-17T10:00:00Z"); }
    static now() { return Date.parse("2026-12-17T10:00:00Z"); }
  }
  new Function("require", "exports", "setTimeout", "Date", src)(
    (name: string) => mocks[name],
    exports,
    (callback: () => void, ms: number) => { assert.equal(ms, 400); waits++; callback(); },
    FixedDate,
  );
  return {
    attempt: (kind: EmailKind, send: () => Promise<void> = async () => { sends++; }) =>
      exports.sendWithinQuota(kind, "synthetic@example.invalid", send),
    setBusy: () => { locked = true; },
    setUnavailable: () => { unavailable = true; },
    setLoggingFailure: () => { acceptedButLoggingFailed = true; },
    outcome: () => ({ sends, waits, growth }),
  };
}

async function main() {
  process.env.RESEND_DAILY_LIMIT = "95";
  process.env.RESEND_MONTHLY_LIMIT = "2900";
  {
    const h = harness(20, 200);
    const kinds: EmailKind[] = ["trial_day_3", "trial_day_6", "trial_ended", "onboarding_nudge", "upgrade_nudge", "checkout_recovery", "weekly_digest"];
    const results = await Promise.all(Array.from({ length: 60 }, (_, i) => h.attempt(kinds[i % kinds.length])));
    assert.equal(results.filter((x) => x.sent).length, 20);
    assert.ok(results.filter((x) => !x.sent).every((x) => x.reason === "growth_daily_cap"));
    assert.deepEqual(h.outcome(), { sends: 20, waits: 20, growth: 20 });
  }
  {
    const h = harness(69, 200);
    assert.equal((await h.attempt("trial_day_3")).sent, true);
    assert.equal((await h.attempt("onboarding_nudge")).reason, "growth_quota_reserved");
    for (const kind of ["signup_verify", "password_reset", "pending_questions_nudge", "privacy_consent_nudge", "application_sent"] as const) {
      assert.equal((await h.attempt(kind)).sent, true);
    }
    assert.equal(h.outcome().waits, 1, "urgent mail bypasses growth pacing");
  }
  {
    const h = harness(2, 2800);
    assert.equal((await h.attempt("weekly_digest")).reason, "growth_quota_reserved");
    assert.equal((await h.attempt("magic_link")).sent, true);
  }
  {
    const h = harness(20, 200);
    assert.equal((await h.attempt("trial_day_3", async () => { throw new Error('{"name":"rate_limit_exceeded","statusCode":429}'); })).reason, "growth_provider_cooldown");
    assert.equal((await h.attempt("upgrade_nudge")).reason, "growth_provider_cooldown");
    assert.equal((await h.attempt("signup_verify")).sent, true);
    assert.deepEqual(h.outcome(), { sends: 1, waits: 1, growth: 0 });
  }
  {
    const busy = harness(20, 200);
    busy.setBusy();
    assert.equal((await busy.attempt("checkout_recovery")).reason, "growth_lock_busy");
    assert.equal(busy.outcome().sends, 0);
    const down = harness(20, 200);
    down.setUnavailable();
    assert.equal((await down.attempt("upgrade_nudge")).reason, "growth_guard_unavailable");
    assert.equal((await down.attempt("pending_questions_nudge")).sent, true);
  }
  {
    const h = harness(20, 200);
    h.setLoggingFailure();
    assert.equal((await h.attempt("trial_ended")).sent, true, "provider acceptance is not retried on log failure");
    assert.equal(h.outcome().sends, 1);
  }
  console.log("Growth email quotas, pacing and protected email regression passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
