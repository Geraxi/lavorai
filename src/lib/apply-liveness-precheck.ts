import { createLivenessGate, livenessMaxChecksFromEnv, type LivenessGate } from "@/lib/auto-apply-liveness-gate";
import { checkJobUrlLiveness, markJobClosed } from "@/lib/job-liveness";

/** Shown instead of creating an application for a posting that is already gone. */
export const JOB_CLOSED_NOT_QUEUED_MESSAGE = "Annuncio chiuso dall'azienda: candidatura non creata.";

/** Parallel liveness probes per request; each probe is already bounded by the gate timeout. */
export const APPLY_PRECHECK_CONCURRENCY = 8;

export function newApplyLivenessGate(): LivenessGate {
  return createLivenessGate({ check: checkJobUrlLiveness, markClosed: markJobClosed, maxChecks: livenessMaxChecksFromEnv() });
}

/**
 * Ids of jobs whose posting is conclusively closed (HTTP 404/410, ATS API
 * removal, explicit "closed" page). Run BEFORE creating Application rows from a
 * user click, so dead listings never occupy a queue slot, wait for a worker
 * tick, or end up as "failed" rows in the user's history.
 *
 * Only conclusive evidence blocks: "unknown", timeouts, errors and checks past
 * the per-request cap are admitted unchanged (the worker re-checks liveness
 * before any submission). This can never cause more sends than before.
 */
export async function findClosedJobIds(
  jobs: ReadonlyArray<{ id: string; url: string }>,
  gate: LivenessGate = newApplyLivenessGate(),
  concurrency = APPLY_PRECHECK_CONCURRENCY,
): Promise<Set<string>> {
  const closed = new Set<string>();
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      if ((await gate.verdict(job)) === "closed") closed.add(job.id);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, jobs.length)) }, worker));
  return closed;
}
