import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createLivenessGate } from "../src/lib/auto-apply-liveness-gate";
import { findClosedJobIds, JOB_CLOSED_NOT_QUEUED_MESSAGE } from "../src/lib/apply-liveness-precheck";

// Production incident (14 Dec 2026): a Pro trial user batch-applied to 30 stale Adzuna
// listings; every one returned HTTP 410/404 and only failed after a worker tick.

async function main() {
  // 1. Closed postings are reported; live / unknown / errors / timeouts are admitted unchanged.
  const marked: string[] = [];
  const states: Record<string, "live" | "closed" | "unknown" | "throw" | "hang"> = {
    live: "live", dead1: "closed", dead2: "closed", unk: "unknown", boom: "throw", slow: "hang",
  };
  const calls: string[] = [];
  const gate = createLivenessGate({
    timeoutMs: 50,
    markClosed: async (id) => { marked.push(id); },
    check: async (url) => {
      calls.push(url);
      const s = states[url];
      if (s === "throw") throw new Error("network");
      if (s === "hang") return new Promise(() => {});
      return { state: s, reason: "test" };
    },
  });
  const jobs = Object.keys(states).map((k) => ({ id: "job-" + k, url: k }));
  const closed = await findClosedJobIds(jobs, gate, 3);
  assert.deepEqual([...closed].sort(), ["job-dead1", "job-dead2"]);
  assert.deepEqual(marked.sort(), ["job-dead1", "job-dead2"], "closed jobs are marked closed for every user");
  assert.equal(calls.length, jobs.length, "each job probed once");
  assert.deepEqual([...(await findClosedJobIds([], gate))], [], "empty input is fine");

  // 2. Per-request check cap: beyond it nothing is blocked and no network call is made.
  const capped = createLivenessGate({ maxChecks: 1, markClosed: async () => {}, check: async () => ({ state: "closed", reason: "x" }) });
  const res = await findClosedJobIds([{ id: "a", url: "a" }, { id: "b", url: "b" }, { id: "c", url: "c" }], capped, 8);
  assert.equal(res.size, 1, "only the checked job can be blocked");

  // 3. Real classifier (mocked HTTP): Adzuna 410 is closed, a bare 404 is NOT removal evidence (live ads answer 404), a live page is live, 5xx is unknown.
  const output = ts.transpileModule(readFileSync("src/lib/job-liveness.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  let status = 410;
  const mod = { exports: {} as Record<string, any> };
  vm.runInNewContext(output, { module: mod, exports: mod.exports, URL, Date, AbortSignal,
    require: (id: string) => id === "@/lib/ats-test-capability" ? { allowUnpublishedRecruiteeOffer: () => false } : { prisma: {} },
    fetch: async (url: string) => ({ status, ok: status >= 200 && status < 300, url, headers: { get: () => "text/html" }, text: async () => "<h1>Offerta</h1>" }),
  });
  const adzuna = "https://www.adzuna.it/details/5829263173?utm_medium=api";
  for (const [s, state] of [[410, "closed"], [404, "unknown"], [200, "live"], [503, "unknown"]] as const) {
    status = s;
    assert.equal((await mod.exports.checkJobUrlLiveness(adzuna)).state, state, "adzuna http " + s);
  }

  // 4. Wiring: both user-click producers probe liveness before they create rows.
  const batch = readFileSync("src/app/api/applications/apply-batch/route.ts", "utf8");
  const check = batch.indexOf("findClosedJobIds(capped)");
  const create = batch.indexOf("prisma.application.create(");
  assert.ok(check > 0 && check < create, "apply-batch checks liveness before creating applications");
  assert.ok(batch.includes("closedIds.has(job.id)") && batch.includes("      closed,\n"), "apply-batch skips closed jobs and reports the count");
  const single = readFileSync("src/app/api/applications/apply/route.ts", "utf8");
  const sCheck = single.indexOf("findClosedJobIds([");
  const sCreate = single.indexOf("prisma.application.create(");
  assert.ok(sCheck > 0 && sCheck < sCreate, "apply checks liveness before creating the application");
  assert.ok(single.includes('error: "job_closed"') && single.includes("status: 409"));
  assert.match(JOB_CLOSED_NOT_QUEUED_MESSAGE, /chiuso/);
  console.log("apply liveness precheck tests passed");
}
main().catch((e) => { console.error(e); process.exit(1); });
