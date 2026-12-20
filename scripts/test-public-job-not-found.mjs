/**
 * HTTP regression against the real public job routes in an isolated Next.js
 * fixture. The catalog is synthetic; no production DB, auth or ATS calls.
 * Run from the repository root: node scripts/test-public-job-not-found.mjs
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const require = createRequire(import.meta.url);
const fixture = await mkdtemp(join(tmpdir(), "lavorai-job-404-test-"));
let server;
let browser;
let logs = "";
const install = async (path, body) => {
  const target = join(fixture, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, body);
};
const publicJobs = "src/app/(marketing)/lavoro";
const heading = "Annuncio non disponibile";
const catalogueLink = /<a\b[^>]*href="\/lavoro"[^>]*>Vedi le offerte attive<\/a>/;
const noindex = /<meta\b[^>]*name="robots"[^>]*content="[^"]*noindex[^"]*"/;
const posting = /<script type="application\/ld\+json">[^<]*"@type":"JobPosting"/;

try {
  const modules = resolve(dirname(require.resolve("next/package.json")), "..");
  await symlink(modules, join(fixture, "node_modules"), "dir");
  await install("package.json", '{"private":true,"dependencies":{"next":"*","react":"*","react-dom":"*"}}');
  await install("tsconfig.json", JSON.stringify({ compilerOptions: { jsx: "react-jsx", paths: { "@/*": ["./src/*"] } } }));
  await install("src/app/layout.tsx", `export const metadata = { robots: { index: true, follow: true } };
export default function Layout({children}) { return <html lang="it"><body>{children}</body></html>; }`);
  await install("src/app/not-found.tsx", `export default function NotFound() { return <h1>Pagina non trovata</h1>; }`);
  for (const file of [
    "src/app/(marketing)/layout.tsx", `${publicJobs}/page.tsx`, `${publicJobs}/[id]/page.tsx`, `${publicJobs}/[id]/not-found.tsx`,
    ...["job-seo","job-source-label","job-catalogue-policy","assisted-reviewed-offers","recruitee-form-capability","application-provider-policy"].map(x => `src/lib/${x}.ts`),
  ]) {
    const target = join(fixture, file);
    await mkdir(dirname(target), { recursive: true });
    await cp(resolve(file), target);
  }
  await install("src/components/site-nav.tsx", "export function SiteNav(){return <header>Navigation fixture</header>}");
  await install("src/components/site-footer.tsx", "export function SiteFooter(){return <footer>Footer fixture</footer>}");
  await install("src/components/design/company-logo.tsx", "export function CompanyLogo(){return null}");
  await install("src/lib/ats-test-capability.ts", "export const excludeAtsTestJobsWhere = {}; export function isAtsTestJobSource(){return false}");
  await install("src/lib/jobs-repo.ts", "export function formatSalary(){return null}");
  await install("src/lib/db.ts", `
const active = {
  id: 'synthetic-active', title: 'Ruolo sintetico attivo', company: 'Società fixture', source: 'recruitee',
  url: 'https://test.example.invalid/o/fake', cachedAt: new Date(), postedAt: new Date(),
  location: 'Milano', closedAt: null, remote: false, description: 'Descrizione sintetica', externalId: 'fixture',
};
const jobs = {
  'synthetic-active': active,
  'synthetic-closed': {...active,id:'synthetic-closed',closedAt:new Date()},
  'synthetic-expired': {...active,id:'synthetic-expired',cachedAt:new Date('2020-01-01')},
  'synthetic-hidden': {...active,id:'synthetic-hidden',source:'ats_test'},
};
export const prisma = {job:{
  async findUnique({where}) {return jobs[where.id] || null},
  async findMany(){return [active]},
  async count(){return 1},
}};
`);
  const reservation = createServer().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const port = reservation.address().port;
  await new Promise((ok, fail) => reservation.close(err => err ? fail(err) : ok()));
  const origin = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--webpack", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: fixture,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_SITE_URL: origin },
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [server.stdout, server.stderr]) stream.on("data", chunk => { logs = (logs + chunk).slice(-16_000); });
  await Promise.race([
    new Promise((ok, fail) => {
      server.once("error", fail);
      server.once("exit", code => fail(new Error(`Next.js exited: ${code}`)));
      server.stdout.on("data", () => { if (logs.includes("Ready in")) ok(); });
    }),
    sleep(20_000, undefined, { ref: false }).then(() => { throw new Error("Next.js did not start"); }),
  ]);
  const get = async (path, ua) => {
    const response = await fetch(origin + path, { redirect: "manual", signal: AbortSignal.timeout(25_000), headers: { "User-Agent": ua } });
    return { status: response.status, location: response.headers.get("location"), html: await response.text() };
  };
  for (const ua of ["Mozilla/5.0", "Googlebot", "Twitterbot"]) {
    for (const id of ["synthetic-missing", "synthetic-closed", "synthetic-hidden"]) {
      const row = await get(`/lavoro/${id}`, ua);
      assert.equal(row.status, 404, `${id} must be a true 404 for ${ua}`);
      assert.equal(row.location, null);
      assert.match(row.html, noindex);
      assert.doesNotMatch(row.html, posting);
      assert.doesNotMatch(row.html, /Candidati con LavorAI/);
    }
  }
  const expired = await get("/lavoro/synthetic-expired", "Googlebot");
  assert.equal(expired.status, 200, "existing expired-job detail behavior is unchanged");
  assert.match(expired.html, noindex);
  assert.match(expired.html, catalogueLink);
  assert.doesNotMatch(expired.html, posting);
  assert.doesNotMatch(expired.html, /Candidati con LavorAI/);
  const active = await get("/lavoro/synthetic-active", "Googlebot");
  assert.equal(active.status, 200);
  assert.match(active.html, posting);
  assert.match(active.html, /Candidati con LavorAI/);
  assert.doesNotMatch(active.html, noindex);
  const hub = await get("/lavoro", "Mozilla/5.0");
  assert.equal(hub.status, 200);
  assert.match(hub.html, /Ruolo sintetico attivo/);
  // Next can emit the not-found boundary as RSC before hydration. Verify the
  // real visitor can see and follow the CTA, not just find it in that payload.
  const { chromium } = require("playwright");
  browser = await chromium.launch({
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}),
    args: ["--no-sandbox"],
  });
  for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport });
    await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    try {
      const result = await page.goto(origin + "/lavoro/synthetic-missing");
      assert.equal(result?.status(), 404);
      await page.getByRole("heading", { name: heading, exact: true }).waitFor();
      const link = page.getByRole("link", { name: "Vedi le offerte attive", exact: true });
      assert.equal(await link.getAttribute("href"), "/lavoro");
      await link.click();
      await page.waitForURL(origin + "/lavoro");
      await page.getByText("Ruolo sintetico attivo", { exact: true }).waitFor();
    } finally { await page.close(); }
  }
  console.log("Public job unavailable, expired and active routes passed against a synthetic catalogue");
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
  await rm(fixture, { recursive: true, force: true });
}
