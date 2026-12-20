import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

async function main() {
  const raw = process.env.GROWTH_EMAIL_TEST_DATABASE_URL;
  if (!raw) throw new Error("GROWTH_EMAIL_TEST_DATABASE_URL is required");
  const url = new URL(raw);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname), "synthetic local Postgres only");
  assert.equal(url.pathname, "/lavorai_growth_email_test");
  process.env.DATABASE_URL = raw;
  process.env.DIRECT_URL = raw;
  process.env.RESEND_DAILY_LIMIT = "95";
  process.env.RESEND_MONTHLY_LIMIT = "2900";
  process.env.USER_NOTIFICATIONS_HOLD = "false";
  process.env.USER_NOTIFICATIONS_NOT_BEFORE = "2026-01-01T00:00:00Z";
  const { prisma } = await import("../src/lib/db");
  const { sendWithinQuota } = await import("../src/lib/email-quota");
  const other = new PrismaClient({ datasourceUrl: raw });
  try {
    await other.$executeRaw`CREATE TABLE "EmailLog" (
      id text PRIMARY KEY, kind text NOT NULL, "to" text NOT NULL, "createdAt" timestamp NOT NULL DEFAULT current_timestamp
    )`;
    let signalLock!: () => void;
    let unlock!: () => void;
    const locked = new Promise<void>((resolve) => { signalLock = resolve; });
    const release = new Promise<void>((resolve) => { unlock = resolve; });
    const otherWorker = other.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(1735274851, 20261217)`;
      signalLock();
      await release;
    });
    let calls = 0;
    const fakeAccepted = async () => { calls++; };
    await locked;
    try {
      assert.equal((await sendWithinQuota("trial_day_3", "trial@example.invalid", fakeAccepted)).reason, "growth_lock_busy");
      assert.equal((await sendWithinQuota("signup_verify", "auth@example.invalid", fakeAccepted)).sent, true);
      assert.equal(calls, 1, "lock blocks only growth");
    } finally { unlock(); await otherWorker; }
    await other.emailLog.createMany({ data: Array.from({ length: 19 }, (_, i) => ({ kind: "trial_day_3", to: `test${i}@example.invalid` })) });
    const burst = await Promise.all([
      sendWithinQuota("trial_day_6", "candidate@example.invalid", fakeAccepted),
      sendWithinQuota("upgrade_nudge", "queued@example.invalid", fakeAccepted),
    ]);
    assert.deepEqual(burst.map(x => x.reason), [null, "growth_daily_cap"]);
    assert.equal(await other.emailLog.count(), 21);
    assert.equal(calls, 2, "only one growth plan reached the fake provider");
  } finally { await Promise.all([prisma.$disconnect(), other.$disconnect()]); }
  console.log("Postgres growth-admission lock and critical bypass passed with a fake sender.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
