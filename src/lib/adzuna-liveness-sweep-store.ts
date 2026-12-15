import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  BACKOFF_HOURS, isTransientReason, sweepCandidates, sweepConfigFromEnv,
  type SweepCandidate, type SweepConfig, type SweepDeps, type SweepOutcome, type SweepStats,
} from "@/lib/adzuna-liveness-sweep";

/**
 * Persistence for the Adzuna liveness sweep. Raw SQL on purpose: the three
 * liveness* columns come from an additive migration that is applied by hand
 * (prisma/migrations/20261215010000_job_liveness_sweep) and are NOT in
 * schema.prisma, so shipping this code before the migration cannot break any
 * other Job query. Every statement is restricted to source = 'adzuna'.
 */
type Db = Pick<typeof prisma, "$queryRaw" | "$executeRaw" | "$transaction">;

export async function sweepColumnsPresent(db: Db = prisma): Promise<boolean> {
  const rows = await db.$queryRaw<{ n: bigint | number }[]>(Prisma.sql`
    SELECT count(*) AS n FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'Job'
      AND column_name IN ('livenessCheckedAt', 'livenessRetryAt', 'livenessUnknownCount')`);
  return Number(rows[0]?.n ?? 0) === 3;
}

/**
 * Open Adzuna jobs that are due: not backing off, never checked or last checked
 * more than recheckDays ago. Never-checked first, then oldest-checked; within a
 * tier the newest postings first (those are what the lists show first).
 */
export async function selectSweepCandidates(limit: number, recheckDays: number, now: Date, db: Db = prisma): Promise<SweepCandidate[]> {
  const staleBefore = new Date(now.getTime() - recheckDays * 86_400_000);
  return db.$queryRaw<SweepCandidate[]>(Prisma.sql`
    SELECT "id", "url" FROM "Job"
    WHERE "source" = 'adzuna' AND "closedAt" IS NULL
      AND ("livenessRetryAt" IS NULL OR "livenessRetryAt" <= ${now})
      AND ("livenessCheckedAt" IS NULL OR "livenessCheckedAt" < ${staleBefore})
    ORDER BY "livenessCheckedAt" ASC NULLS FIRST, "postedAt" DESC NULLS LAST
    LIMIT ${limit}`);
}

export async function countSweepBacklog(recheckDays: number, now: Date, db: Db = prisma): Promise<{ neverChecked: number; due: number; openTotal: number }> {
  const staleBefore = new Date(now.getTime() - recheckDays * 86_400_000);
  const rows = await db.$queryRaw<{ never: bigint | number; due: bigint | number; total: bigint | number }[]>(Prisma.sql`
    SELECT count(*) FILTER (WHERE "livenessCheckedAt" IS NULL) AS never,
           count(*) FILTER (WHERE ("livenessRetryAt" IS NULL OR "livenessRetryAt" <= ${now})
                              AND ("livenessCheckedAt" IS NULL OR "livenessCheckedAt" < ${staleBefore})) AS due,
           count(*) AS total
    FROM "Job" WHERE "source" = 'adzuna' AND "closedAt" IS NULL`);
  const r = rows[0];
  return { neverChecked: Number(r?.never ?? 0), due: Number(r?.due ?? 0), openTotal: Number(r?.total ?? 0) };
}

/** Persist outcomes: close conclusive 404-style removals, stamp live, back off unknown. */
export async function applySweepOutcomes(outcomes: readonly SweepOutcome[], now: Date, db: Db = prisma): Promise<void> {
  const closed = outcomes.filter((o) => o.kind === "closed").map((o) => o.id);
  const live = outcomes.filter((o) => o.kind === "live").map((o) => o.id);
  const unknownTransient = outcomes.filter((o) => o.kind === "unknown" && isTransientReason(o.reason)).map((o) => o.id);
  const unknownOther = outcomes.filter((o) => o.kind === "unknown" && !isTransientReason(o.reason)).map((o) => o.id);
  const ops: Prisma.PrismaPromise<number>[] = [];
  if (closed.length) ops.push(db.$executeRaw(Prisma.sql`
    UPDATE "Job" SET "closedAt" = ${now}, "livenessCheckedAt" = ${now}, "livenessRetryAt" = NULL, "livenessUnknownCount" = 0
    WHERE "id" IN (${Prisma.join(closed)}) AND "source" = 'adzuna' AND "closedAt" IS NULL`));
  if (live.length) ops.push(db.$executeRaw(Prisma.sql`
    UPDATE "Job" SET "livenessCheckedAt" = ${now}, "livenessRetryAt" = NULL, "livenessUnknownCount" = 0
    WHERE "id" IN (${Prisma.join(live)}) AND "source" = 'adzuna'`));
  for (const [ids, { base, cap }] of [[unknownTransient, BACKOFF_HOURS.transient], [unknownOther, BACKOFF_HOURS.other]] as const) {
    if (!ids.length) continue;
    // Exponential backoff from the stored count: base * 2^count hours, capped.
    ops.push(db.$executeRaw(Prisma.sql`
      UPDATE "Job" SET "livenessCheckedAt" = ${now},
        "livenessRetryAt" = ${now}::timestamp + make_interval(hours => LEAST(${base}::int * power(2, COALESCE("livenessUnknownCount", 0)), ${cap}::int)::int),
        "livenessUnknownCount" = COALESCE("livenessUnknownCount", 0) + 1
      WHERE "id" IN (${Prisma.join(ids as string[])}) AND "source" = 'adzuna' AND "closedAt" IS NULL`));
  }
  if (ops.length) await db.$transaction(ops);
}

export type SweepRunSummary = {
  ok: true;
  enabled: boolean;
  skipped?: "disabled" | "migration_missing";
  config?: Omit<SweepConfig, "enabled">;
  stats?: SweepStats;
  backlog?: { neverChecked: number; due: number; openTotal: number };
  ms: number;
};

/** One cron run. Never throws for expected conditions (disabled, migration missing). */
export async function runAdzunaLivenessSweep(
  env: Record<string, string | undefined> = process.env,
  deps?: SweepDeps,
  db: Db = prisma,
): Promise<SweepRunSummary> {
  const t0 = Date.now();
  const { enabled, ...config } = sweepConfigFromEnv(env);
  if (!enabled) return { ok: true, enabled, skipped: "disabled", ms: Date.now() - t0 };
  if (!(await sweepColumnsPresent(db))) return { ok: true, enabled, skipped: "migration_missing", ms: Date.now() - t0 };
  const now = new Date();
  const candidates = await selectSweepCandidates(config.batchSize, config.recheckDays, now, db);
  const { outcomes, stats } = await sweepCandidates(candidates, config, deps);
  await applySweepOutcomes(outcomes, new Date(), db);
  const backlog = await countSweepBacklog(config.recheckDays, new Date(), db);
  return { ok: true, enabled, config, stats, backlog, ms: Date.now() - t0 };
}
