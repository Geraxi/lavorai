import { checkJobUrlLiveness, type JobLivenessResult } from "@/lib/job-liveness";

/**
 * Adzuna liveness sweep: bounded, polite background pass that closes dead
 * Adzuna listings so they leave job lists, search, digests and auto-apply.
 *
 * Why: the catalogue only learns an Adzuna ad is gone when someone tries to
 * apply (14 Dec 2026: 53.8k "open" Adzuna rows, ~3/4 of a random sample already
 * answer "Purtroppo, questo lavoro non è più disponibile").
 *
 * Rules (conservative on purpose):
 *  - A job is closed ONLY on conclusive evidence: HTTP 410 or Adzuna's own
 *    "ad unavailable" page text. A bare 404 is NOT conclusive for Adzuna (live,
 *    freshly listed ads also answer 404 while rendering the ad), 403 is a bot
 *    wall, timeouts/5xx/anything else are "unknown".
 *  - unknown => the row stays open, the check time is recorded and the next
 *    attempt backs off (6h..2d for network errors/5xx, 1d..7d otherwise).
 *  - HTTP 429 => stop the whole run at once (nothing recorded for that row).
 *    Many 403s or a run of network failures also stop the run (circuit breaker).
 *  - Low concurrency + delay between requests; hard deadline inside the function limit.
 *
 * Env (all optional):
 *   ADZUNA_SWEEP_ENABLED        "true" to run; anything else = kill switch (default OFF)
 *   ADZUNA_SWEEP_BATCH_SIZE     jobs per run, 1..1000   (default 200)
 *   ADZUNA_SWEEP_CONCURRENCY    parallel requests, 1..6 (default 3)
 *   ADZUNA_SWEEP_DELAY_MS       pause after each request per worker, 0..5000 (default 250)
 *   ADZUNA_SWEEP_RECHECK_DAYS   re-verify live jobs after N days, 1..30 (default 3)
 *   ADZUNA_SWEEP_DEADLINE_MS    stop starting checks after this, 10000..240000 (default 150000)
 */
export const SWEEP_DEFAULTS = { batchSize: 200, concurrency: 3, delayMs: 250, recheckDays: 3, deadlineMs: 150_000 } as const;

export type SweepConfig = {
  enabled: boolean;
  batchSize: number;
  concurrency: number;
  delayMs: number;
  recheckDays: number;
  deadlineMs: number;
};

function intFromEnv(raw: string | undefined, min: number, max: number, fallback: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

export function sweepConfigFromEnv(env: Record<string, string | undefined> = process.env): SweepConfig {
  return {
    enabled: ["1", "true", "yes", "on"].includes((env.ADZUNA_SWEEP_ENABLED ?? "").trim().toLowerCase()),
    batchSize: intFromEnv(env.ADZUNA_SWEEP_BATCH_SIZE, 1, 1000, SWEEP_DEFAULTS.batchSize),
    concurrency: intFromEnv(env.ADZUNA_SWEEP_CONCURRENCY, 1, 6, SWEEP_DEFAULTS.concurrency),
    delayMs: intFromEnv(env.ADZUNA_SWEEP_DELAY_MS, 0, 5000, SWEEP_DEFAULTS.delayMs),
    recheckDays: intFromEnv(env.ADZUNA_SWEEP_RECHECK_DAYS, 1, 30, SWEEP_DEFAULTS.recheckDays),
    deadlineMs: intFromEnv(env.ADZUNA_SWEEP_DEADLINE_MS, 10_000, 240_000, SWEEP_DEFAULTS.deadlineMs),
  };
}

export type SweepCandidate = { id: string; url: string };
export type SweepKind = "closed" | "live" | "unknown";
export type SweepOutcome = { id: string; kind: SweepKind; reason: string };
export type SweepStopReason = "rate_limited" | "blocked" | "upstream_unhealthy" | "deadline" | null;
export type SweepStats = {
  checked: number; closed: number; live: number; unknown: number;
  byReason: Record<string, number>; stopped: SweepStopReason;
};

/** Only these verdicts are conclusive enough to close a shared listing. */
const CONCLUSIVE_CLOSED_REASONS = new Set(["http_410", "adzuna_ad_unavailable"]);

export function classifySweepResult(result: Pick<JobLivenessResult, "state" | "reason">): SweepKind {
  if (result.state === "closed") return CONCLUSIVE_CLOSED_REASONS.has(result.reason) ? "closed" : "unknown";
  if (result.state === "live") return "live";
  return "unknown";
}

export const BACKOFF_HOURS = {
  /** network errors / 5xx: try again soon, but never hammer a struggling host. */
  transient: { base: 6, cap: 48 },
  /** 403 bot wall, unconfirmed 404, anything else inconclusive. */
  other: { base: 24, cap: 168 },
} as const;

export const isTransientReason = (reason: string): boolean => reason === "network_or_timeout" || /^http_5\d\d$/.test(reason);

/** Retry delay after an inconclusive check; unknownCount is the NEW count (>= 1). Mirrors the SQL in the store. */
export function unknownBackoffMs(reason: string, unknownCount: number): number {
  const { base, cap } = isTransientReason(reason) ? BACKOFF_HOURS.transient : BACKOFF_HOURS.other;
  return Math.min(base * 2 ** Math.max(0, unknownCount - 1), cap) * 3_600_000;
}

export type SweepDeps = {
  check: (url: string) => Promise<Pick<JobLivenessResult, "state" | "reason">>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
};
export const defaultSweepDeps: SweepDeps = {
  check: checkJobUrlLiveness,
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const BLOCKED_MIN_SAMPLES = 5;
const UNHEALTHY_CONSECUTIVE = 10;

/**
 * Check candidates (already ordered by the store: never-checked / oldest-checked
 * first) with bounded concurrency. Pure of any DB access: returns outcomes to persist.
 */
export async function sweepCandidates(
  candidates: readonly SweepCandidate[],
  config: Pick<SweepConfig, "concurrency" | "delayMs" | "deadlineMs" | "batchSize">,
  deps: SweepDeps = defaultSweepDeps,
): Promise<{ outcomes: SweepOutcome[]; stats: SweepStats }> {
  const startedAt = deps.now();
  const queue = candidates.slice(0, config.batchSize);
  const outcomes: SweepOutcome[] = [];
  const stats: SweepStats = { checked: 0, closed: 0, live: 0, unknown: 0, byReason: {}, stopped: null };
  let next = 0;
  let blocked403 = 0;
  let consecutiveUnhealthy = 0;
  const stop = (reason: Exclude<SweepStopReason, null>) => { stats.stopped ??= reason; };

  const worker = async () => {
    while (!stats.stopped && next < queue.length) {
      if (deps.now() - startedAt >= config.deadlineMs) { stop("deadline"); break; }
      const job = queue[next++];
      let result: Pick<JobLivenessResult, "state" | "reason">;
      try { result = await deps.check(job.url); } catch { result = { state: "unknown", reason: "network_or_timeout" }; }
      if (result.reason === "http_429") { stop("rate_limited"); break; } // not recorded: retried first next run
      stats.checked++;
      stats.byReason[result.reason] = (stats.byReason[result.reason] ?? 0) + 1;
      const kind = classifySweepResult(result);
      outcomes.push({ id: job.id, kind, reason: result.reason });
      stats[kind]++;
      if (result.reason === "http_403") blocked403++;
      const unhealthy = kind === "unknown" && isTransientReason(result.reason);
      consecutiveUnhealthy = unhealthy ? consecutiveUnhealthy + 1 : 0;
      if (blocked403 >= BLOCKED_MIN_SAMPLES && blocked403 / stats.checked >= 0.5) stop("blocked");
      if (consecutiveUnhealthy >= UNHEALTHY_CONSECUTIVE) stop("upstream_unhealthy");
      if (config.delayMs > 0 && !stats.stopped) await deps.sleep(config.delayMs + Math.floor(Math.random() * Math.min(100, config.delayMs)));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(config.concurrency, queue.length || 1)) }, worker));
  return { outcomes, stats };
}
