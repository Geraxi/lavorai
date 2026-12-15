import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import {
  BACKOFF_HOURS, SWEEP_DEFAULTS, classifySweepResult, isTransientReason, sweepCandidates, sweepConfigFromEnv, unknownBackoffMs,
  type SweepDeps,
} from "../src/lib/adzuna-liveness-sweep";
import { catalogueWhere } from "../src/lib/job-catalogue-policy";

// Incident context (15 Dec 2026): 53.8k Adzuna rows were "open" but ~3/4 of a random sample
// answer "Purtroppo, questo lavoro non è più disponibile" (HTTP 410, or 404). BUT live, freshly
// listed ads can also answer HTTP 404 while rendering the ad, so a bare 404 must never close a job.

function fakeClock() {
  let t = 1_000_000;
  const sleeps: number[] = [];
  return { deps: (check: SweepDeps["check"]): SweepDeps => ({ check, now: () => t, sleep: async (ms) => { sleeps.push(ms); t += ms; } }), sleeps, advance: (ms: number) => { t += ms; }, get t() { return t; } };
}
const cfg = { concurrency: 3, delayMs: 0, deadlineMs: 60_000, batchSize: 100 };
const jobs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: "j" + i, url: "https://www.adzuna.it/details/" + i }));

async function main() {
  // 1. Config: kill switch defaults OFF, clamping, garbage falls back to defaults.
  assert.equal(sweepConfigFromEnv({}).enabled, false, "off unless explicitly enabled");
  for (const v of ["true", "1", "ON", " yes "]) assert.equal(sweepConfigFromEnv({ ADZUNA_SWEEP_ENABLED: v }).enabled, true, v);
  for (const v of ["false", "0", "", "maybe"]) assert.equal(sweepConfigFromEnv({ ADZUNA_SWEEP_ENABLED: v }).enabled, false, v);
  assert.deepEqual({ ...sweepConfigFromEnv({}), enabled: undefined }, { ...SWEEP_DEFAULTS, enabled: undefined });
  const c = sweepConfigFromEnv({ ADZUNA_SWEEP_BATCH_SIZE: "50", ADZUNA_SWEEP_CONCURRENCY: "2", ADZUNA_SWEEP_DELAY_MS: "500", ADZUNA_SWEEP_RECHECK_DAYS: "7", ADZUNA_SWEEP_DEADLINE_MS: "90000" });
  assert.deepEqual([c.batchSize, c.concurrency, c.delayMs, c.recheckDays, c.deadlineMs], [50, 2, 500, 7, 90000]);
  for (const [k, bad] of [["BATCH_SIZE", "0"], ["BATCH_SIZE", "5000"], ["CONCURRENCY", "50"], ["CONCURRENCY", "abc"], ["DELAY_MS", "-1"], ["RECHECK_DAYS", "0"], ["DEADLINE_MS", "999999"]] as const)
    assert.equal(sweepConfigFromEnv({ ["ADZUNA_SWEEP_" + k]: bad })[({ BATCH_SIZE: "batchSize", CONCURRENCY: "concurrency", DELAY_MS: "delayMs", RECHECK_DAYS: "recheckDays", DEADLINE_MS: "deadlineMs" } as const)[k]], SWEEP_DEFAULTS[({ BATCH_SIZE: "batchSize", CONCURRENCY: "concurrency", DELAY_MS: "delayMs", RECHECK_DAYS: "recheckDays", DEADLINE_MS: "deadlineMs" } as const)[k]], k + "=" + bad);

  // 2. Only conclusive removal closes; a bare 404, 403, timeouts and 5xx stay unknown.
  assert.equal(classifySweepResult({ state: "closed", reason: "http_410" }), "closed");
  assert.equal(classifySweepResult({ state: "closed", reason: "adzuna_ad_unavailable" }), "closed");
  for (const reason of ["http_404", "posting_closed_message", "job_error_redirect"]) assert.equal(classifySweepResult({ state: "closed", reason }), "unknown", reason);
  assert.equal(classifySweepResult({ state: "unknown", reason: "http_403" }), "unknown");
  assert.equal(classifySweepResult({ state: "unknown", reason: "http_404_unconfirmed" }), "unknown");
  assert.equal(classifySweepResult({ state: "live", reason: "adzuna_404_ad_rendered" }), "live");

  // 3. Backoff: exponential, capped, shorter for transient failures.
  const H = 3_600_000;
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => unknownBackoffMs("http_403", n) / H), [24, 48, 96, 168, 168]);
  assert.deepEqual([1, 2, 3, 4].map((n) => unknownBackoffMs("network_or_timeout", n) / H), [6, 12, 24, 48]);
  assert.ok(isTransientReason("http_503") && isTransientReason("network_or_timeout") && !isTransientReason("http_403") && !isTransientReason("http_404_unconfirmed"));
  assert.deepEqual(BACKOFF_HOURS, { transient: { base: 6, cap: 48 }, other: { base: 24, cap: 168 } });

  // 4. Batch run: outcomes per kind, bounded concurrency, politeness delay, batch size.
  {
    const clock = fakeClock(); let inflight = 0, peak = 0; const seen: string[] = [];
    const answers: Record<string, { state: "live" | "closed" | "unknown"; reason: string }> = {
      j0: { state: "closed", reason: "http_410" }, j1: { state: "closed", reason: "adzuna_ad_unavailable" }, j2: { state: "live", reason: "adzuna_404_ad_rendered" },
      j3: { state: "unknown", reason: "http_403" }, j4: { state: "closed", reason: "http_404" }, j5: { state: "unknown", reason: "network_or_timeout" },
    };
    const { outcomes, stats } = await sweepCandidates(jobs(8), { ...cfg, delayMs: 200, concurrency: 3, batchSize: 7 }, clock.deps(async (url) => {
      inflight++; peak = Math.max(peak, inflight); seen.push(url); await Promise.resolve(); inflight--;
      return answers["j" + url.split("/").pop()] ?? { state: "live", reason: "no_closed_signal" };
    }));
    assert.equal(stats.checked, 7, "batch size caps the run"); assert.equal(seen.length, 7);
    assert.ok(peak <= 3, "concurrency bound, peak=" + peak);
    assert.equal(outcomes.find((o) => o.id === "j0")!.kind, "closed");
    assert.equal(outcomes.find((o) => o.id === "j1")!.kind, "closed");
    assert.equal(outcomes.find((o) => o.id === "j2")!.kind, "live");
    assert.equal(outcomes.find((o) => o.id === "j3")!.kind, "unknown");
    assert.equal(outcomes.find((o) => o.id === "j4")!.kind, "unknown", "bare http_404 never closes");
    assert.equal(outcomes.find((o) => o.id === "j5")!.kind, "unknown");
    assert.deepEqual([stats.closed, stats.live, stats.unknown], [2, 2, 3]);
    assert.equal(stats.stopped, null);
    assert.equal(stats.byReason.http_403, 1);
    assert.ok(clock.sleeps.length >= 4 && clock.sleeps.every((ms) => ms >= 200 && ms < 300), "delay between requests");
  }

  // 5. HTTP 429 stops the run immediately and is NOT recorded (row stays first in line).
  {
    const clock = fakeClock(); const seen: string[] = [];
    const { outcomes, stats } = await sweepCandidates(jobs(50), { ...cfg, concurrency: 1 }, clock.deps(async (url) => {
      seen.push(url);
      return seen.length === 4 ? { state: "unknown", reason: "http_429" } : { state: "live", reason: "no_closed_signal" };
    }));
    assert.equal(stats.stopped, "rate_limited"); assert.equal(seen.length, 4);
    assert.equal(outcomes.length, 3, "the 429 row is not recorded"); assert.ok(!outcomes.some((o) => o.id === "j3"));
  }

  // 6. Circuit breakers: bot wall (many 403) and a run of network failures.
  {
    const clock = fakeClock();
    const r = await sweepCandidates(jobs(100), { ...cfg, concurrency: 1 }, clock.deps(async () => ({ state: "unknown", reason: "http_403" })));
    assert.equal(r.stats.stopped, "blocked"); assert.ok(r.stats.checked <= 6, "stops after a handful of 403s, checked=" + r.stats.checked);
    const mixed = await sweepCandidates(jobs(100), { ...cfg, concurrency: 1 }, clock.deps(async (u) => Number(u.split("/").pop()) % 10 === 0 ? { state: "unknown", reason: "http_403" } : { state: "live", reason: "no_closed_signal" }));
    assert.equal(mixed.stats.stopped, null, "an occasional 403 does not stop the sweep"); assert.equal(mixed.stats.checked, 100);
    const down = await sweepCandidates(jobs(100), { ...cfg, concurrency: 1 }, clock.deps(async () => { throw new Error("ECONNRESET"); }));
    assert.equal(down.stats.stopped, "upstream_unhealthy"); assert.equal(down.stats.checked, 10);
    assert.ok(down.outcomes.every((o) => o.kind === "unknown"), "thrown errors are unknown, never closed");
  }

  // 7. Deadline: no new checks start after it.
  {
    const clock = fakeClock();
    const { stats } = await sweepCandidates(jobs(100), { ...cfg, concurrency: 1, deadlineMs: 1000 }, clock.deps(async () => { clock.advance(300); return { state: "live", reason: "no_closed_signal" }; }));
    assert.equal(stats.stopped, "deadline"); assert.equal(stats.checked, 4);
  }

  // 8. Real classifier against mocked Adzuna responses (no network).
  {
    const output = ts.transpileModule(readFileSync("src/lib/job-liveness.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const gone = "<html><title>Grafico - adzuna.it</title><nav>menu</nav><p>Purtroppo, questo lavoro non è più disponibile.</p><p>Descrizione: Cercasi grafico</p></html>";
    const goneGeneric = "<html><title>Pagina non disponibile - adzuna.it</title><p>Pagina non disponibile</p></html>";
    const liveAd = "<html><title>Segretaria - adzuna.it</title><p>NUOVO</p><a>Invia la tua candidatura</a><p>Per azienda edile ricerchiamo 1 Segretaria</p></html>";
    let r = { status: 200, url: "", ct: "text/html; charset=UTF-8", html: liveAd };
    const mod = { exports: {} as Record<string, any> };
    vm.runInNewContext(output, { module: mod, exports: mod.exports, URL, Date, AbortSignal,
      require: (id: string) => id === "@/lib/ats-test-capability" ? { allowUnpublishedRecruiteeOffer: () => false } : { prisma: {} },
      fetch: async (url: string) => ({ status: r.status, ok: r.status >= 200 && r.status < 300, url: r.url || url, headers: { get: () => r.ct }, text: async () => r.html }),
    });
    const url = "https://www.adzuna.it/details/6002759474?utm_medium=api&utm_source=e4c398a6";
    const verdict = async (over: Partial<typeof r>) => { r = { status: 200, url: "", ct: "text/html; charset=UTF-8", html: liveAd, ...over }; const v = await mod.exports.checkJobUrlLiveness(url); return classifySweepResult(v) + ":" + v.reason; };
    assert.equal(await verdict({ status: 410, html: gone }), "closed:adzuna_ad_unavailable");
    assert.equal(await verdict({ status: 404, html: gone }), "closed:adzuna_ad_unavailable", "404 + expired-ad text is closed");
    assert.equal(await verdict({ status: 410, html: goneGeneric }), "closed:adzuna_ad_unavailable");
    assert.equal(await verdict({ status: 410, html: "", ct: "text/plain" }), "closed:http_410", "explicit 410 without a body is still Gone");
    assert.equal(await verdict({ status: 404, html: liveAd }), "live:adzuna_404_ad_rendered", "REGRESSION: live fresh ads answer 404 and must stay open");
    assert.equal((await mod.exports.checkJobUrlLiveness(url)).state, "live");
    assert.equal(await verdict({ status: 404, html: "<html><h1>Oops</h1></html>" }), "unknown:http_404_unconfirmed", "a bare 404 is not removal evidence");
    assert.equal(await verdict({ status: 200, html: liveAd }), "live:no_closed_signal");
    assert.equal(await verdict({ status: 200, html: gone }), "closed:adzuna_ad_unavailable");
    for (const status of [403, 429, 500, 503]) assert.equal(await verdict({ status, html: "<html>blocked</html>" }), "unknown:http_" + status);
    assert.equal(await verdict({ status: 200, url: "https://careers.acme.test/job/1" }), "unknown:changed_posting_host", "redirect to employer is not judged here");
    // Other portals keep the old rule (HTTP 404/410 close).
    for (const status of [404, 410]) { r = { status, url: "", ct: "text/html", html: "x" }; assert.equal((await mod.exports.checkJobUrlLiveness("https://careers.acme.test/job/1")).state, "closed"); }
  }

  // 9. Wiring and safety.
  const route = readFileSync("src/app/api/cron/adzuna-liveness-sweep/route.ts", "utf8");
  assert.ok(route.includes("CRON_SECRET") && route.includes('authorization') && route.includes("status: 401"), "same bearer-secret auth as the other crons");
  assert.ok(route.indexOf("status: 401") < route.indexOf("runAdzunaLivenessSweep"), "auth before any work");
  assert.match(route, /maxDuration = 300/);
  const vercel = JSON.parse(readFileSync("vercel.json", "utf8"));
  const cron = vercel.crons.find((x: { path: string }) => x.path === "/api/cron/adzuna-liveness-sweep");
  assert.ok(cron && cron.schedule === "*/10 * * * *", "cron registered every 10 minutes");
  assert.equal(new Set(vercel.crons.map((x: { path: string }) => x.path)).size, vercel.crons.length, "no duplicate cron paths");
  const store = readFileSync("src/lib/adzuna-liveness-sweep-store.ts", "utf8");
  const statements = store.split("Prisma.sql").slice(1);
  assert.ok(statements.length >= 6);
  for (const s of statements.filter((x) => !x.includes("information_schema"))) assert.match(s.split("\`)")[0], /'adzuna'/, "every SQL statement is restricted to source='adzuna'");
  assert.ok(!/DELETE\s|DROP\s|TRUNCATE/i.test(store), "the sweep never deletes anything");
  assert.ok(store.indexOf("if (!enabled)") > 0 && store.indexOf("if (!enabled)") < store.indexOf("if (!(await sweepColumnsPresent(db)))"), "kill switch first, then migration guard");
  const migration = readFileSync("prisma/migrations/20261215010000_job_liveness_sweep/migration.sql", "utf8").replace(/--.*$/gm, "");
  assert.equal([...migration.matchAll(/ADD COLUMN IF NOT EXISTS/g)].length, 3);
  assert.ok(!/NOT NULL|DEFAULT|DROP|UPDATE|DELETE|INDEX|ALTER COLUMN|TYPE/i.test(migration), "migration is additive: nullable columns only");
  assert.ok(!readFileSync("prisma/schema.prisma", "utf8").includes("livenessCheckedAt"), "schema.prisma untouched: deploying before the migration cannot break Job queries");

  // 10. Closed jobs disappear from every user-facing list.
  assert.equal((catalogueWhere() as { closedAt?: unknown }).closedAt, null, "catalogueWhere hides closed jobs");
  const repo = readFileSync("src/lib/jobs-repo.ts", "utf8");
  assert.ok(repo.includes("const and: WhereClause[] = [catalogueWhere()]"), "search/list queries go through catalogueWhere");
  assert.ok(/closedAt: null[\s\S]{0,80}cachedAt|cachedAt[\s\S]{0,120}closedAt: null/.test(readFileSync("src/components/upgrade-prompt.tsx", "utf8")), "paywall teaser pool excludes closed jobs");
  console.log("adzuna liveness sweep tests passed");
}
main().catch((e) => { console.error(e); process.exit(1); });
