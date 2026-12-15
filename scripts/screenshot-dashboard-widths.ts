/**
 * Capture after (this branch) dashboard at key widths + before from main.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { execSync } from "node:child_process";
import { runInNewContext } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { chromium } from "playwright";
import { EMPTY_PROFILE } from "../src/lib/cv-profile-types";
import { STAGE_ORDER } from "../src/components/ui-premium/tone";
import { buildDashboardFixtureCss } from "./lib/compile-fixture-css";

const out = resolve(process.env.WORKSPACE_SCREENSHOT_DIR || "/opt/cursor/artifacts");
mkdirSync(out, { recursive: true });
const fixtureDir = resolve("/tmp/lavorai-dash-shots");
mkdirSync(fixtureDir, { recursive: true });

execSync("git fetch origin main", { stdio: "inherit" });
for (const [remote, local] of [
  ["src/app/(app)/dashboard/page.tsx", "main-page.tsx"],
  ["src/app/(app)/dashboard/dashboard.css", "main-dashboard.css"],
  ["src/components/dashboard-stat-tile.tsx", "main-dashboard-stat-tile.tsx"],
  ["src/components/ui-premium/shell.css", "main-shell.css"],
  ["src/components/ui-premium/premium.css", "main-premium.css"],
]) {
  writeFileSync(join(fixtureDir, local), execSync(`git show "origin/main:${remote}"`, { encoding: "buffer" }));
}

const now = new Date();
const iso = (delta) => new Date(+now + delta * 86400_000).toISOString().slice(0, 10);
const h = React.createElement;
const { build } = createRequire(require.resolve("tsx/package.json"))("esbuild");
const profile = {
  ...EMPTY_PROFILE, firstName: "Sofia", lastName: "Marini", title: "Product Designer", city: "Milano", email: "sofia@example.invalid",
  summary: "Progetto prodotti digitali facendo ricerca con gli utenti e collaborando con team di prodotto e sviluppo.",
  experiences: Array.from({ length: 5 }, (_, i) => ({
    role: i === 0 ? "Senior Product Designer" : "Product Designer", company: ["Studio Lume", "Forma", "Nuovo Spazio", "Atlantide", "Nodo"][i],
    location: "Milano", startDate: String(2025 - i), endDate: i ? String(2026 - i) : "",
    description: "Progettazione di flussi e interfacce accessibili.",
    bullets: ["Analisi dei bisogni e prototipazione.", "Collaborazione con un team multidisciplinare."],
  })),
  education: [{ degree: "Design della Comunicazione", school: "Politecnico di Milano", location: "Milano", startDate: "2015", endDate: "2018", notes: "" }],
  skills: ["Figma", "UX research", "Prototipazione", "Design systems"].map((name) => ({ name })),
  languages: [{ name: "Italiano", level: "C2" }, { name: "Inglese", level: "B2" }],
  links: [{ label: "Portfolio completo", url: "https://example.invalid/portfolio" }],
};
const company = ["Atelier", "Linea Studio", "Campus", "Scale", "Orizzonte", "Forma"];
const records = company.map((name, i) => ({
  id: `synthetic-${i}`, createdAt: new Date(+now - i * 86400_000),
  lastReplyAt: new Date(+now - i * 3600_000), stage: STAGE_ORDER[i + 7],
  job: { title: i === 1 ? "Senior Product Designer, Design Systems" : "Product Designer", company: name, url: "https://example.invalid" },
}));
const weeks = Array.from({ length: 8 }, (_, i) => ({
  start: iso(-56 + i * 7), end: iso(-50 + i * 7),
  sent: [0, 4, 2, 5, 4, 8, 7, 10][i], replies: [0, 1, 1, 2, 1, 3, 3, 4][i],
}));
const daily = (tail) => [...Array(30 - tail.length).fill(0), ...tail];
const attentionItems = [
  { id: "review", kind: "application", title: "Product Designer · Studio Lume", detail: "Rivedi la candidatura preparata", href: "/applications?id=synthetic-review&includeAll=1", unread: true },
  { id: "questions", kind: "application", title: "Product Designer · Forma", detail: "Completa le risposte richieste", href: "/questions", unread: true },
  { id: "reply", kind: "message", title: "Linea Studio", detail: "Nessuna tua risposta nella selezione recente · controlla il messaggio", href: "/inbox?message=reply", unread: true, date: new Date(+now - 3600_000).toISOString() },
  { id: "check", kind: "application", title: "Product Designer · Campus", detail: "Controlla il problema di invio", href: "/applications?id=synthetic-check&includeAll=1" },
  { id: "draft", kind: "message", title: "Orizzonte", detail: "Bozza salvata da completare", href: "/inbox?message=draft", unread: true },
];

function makeFixtures(mode) {
  const fixtures = new Map([
    ["@/lib/session", { getCurrentUser: async () => ({ id: "synthetic", name: "Sofia Marini", emailVerified: now, subscriptionStatus: "active" }) }],
    ["next-intl/server", { getLocale: async () => "it" }],
    ["next-intl", { useLocale: () => "it", useTranslations: () => (key) => ({ sectionWork: "Lavoro", sectionProfile: "Profilo", logout: "Esci" }[key] ?? key) }],
    ["next/navigation", { usePathname: () => "/dashboard" }],
    ["next-auth/react", { signOut: () => {} }],
    ["swr", { __esModule: true, default: () => ({}) }],
    ["@/components/auto-apply-toggle", { AutoApplyToggle: () => h("span", null, "Auto-apply") }],
    ["@/components/ui/shader-aurora-veil", { ShaderAuroraVeil: () => null }],
    ["@/lib/attention-repository", { getAttentionQueue: async () => ({ items: attentionItems }) }],
    ["@/lib/onboarding", { getOnboardingState: async () => ({ hasVerifiedEmail: true, hasUploadedCv: true, hasSetPreferences: true }) }],
    ["@/lib/db", { prisma: {
      cVProfile: { findUnique: async () => profile },
      cVDocument: { findFirst: async () => ({ id: "cv1", originalFilename: "Sofia_Marini_CV.pdf", createdAt: now }) },
      application: { findMany: async ({ take }) => records.slice(0, take) },
    } }],
    ["@/lib/cv-profile-types", { rowToProfile: () => profile }],
    ["@/lib/dashboard-metrics-shared", {
      applicationStage: (r) => r.stage,
      getApplicationStageCounts: async () => ({ total: 135, stages: Object.fromEntries(STAGE_ORDER.map((stage, i) => [stage, stage === "sent" ? 42 : stage === "sent_unverified" ? 13 : i === 0 ? 2 : i + 3])) }),
      getRecruiterReplies: async () => 9, getInterviewInvites: async () => 3, getOffers: async () => 1, getMatchingOpportunityCount: async () => 24,
      getDashboardTimeSeries: async () => ({
        daily: {
          confirmed: daily([1, 0, 0, 2, 0, 1, 0, 0, 0, 3, 0, 1, 0, 0, 0, 2, 0, 0, 0, 1, 0, 1, 0, 2, 0, 2]),
          replies: daily([0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 2, 0, 1, 0, 0, 1, 1]),
          interviews: daily([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1]),
        },
        weeks,
      }),
    }],
    ["@/components/new-search-button", { NewSearchButton: () => h("a", { href: "/discover", className: "pm-btn-primary" }, "Nuova ricerca") }],
    ["@/components/welcome-modal", { WelcomeModal: () => null }],
    ["@/components/dashboard-live-refresh", { DashboardLiveRefresh: () => null }],
    ["@/components/post-login-checkout", { PostLoginCheckout: () => null }],
    ["@/components/dashboard-cv-preview", {
      DashboardCvPreview: ({ summary }) => h("div", { id: "cv-preview-root", className: "dash-cv-trigger" }, summary, h("span", { className: "dash-cv-action" }, "Anteprima CV")),
    }],
    ["next/link", { __esModule: true, default: ({ children, ...props }) => h("a", props, children) }],
  ]);
  if (mode === "before") fixtures.set("./dashboard.css", {});
  return fixtures;
}

const projectRequire = createRequire(resolve("package.json"));
function loadModule(input, fixtures, cache = new Map()) {
  const full = [".tsx", ".ts"].map((ext) => input + ext).find((path) => { try { readFileSync(path); return true; } catch { return false; } }) ?? input;
  if (cache.has(full)) return cache.get(full);
  const exportsObj = {};
  cache.set(full, exportsObj);
  const code = ts.transpileModule(readFileSync(full, "utf8"), {
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  runInNewContext(code, {
    exports: exportsObj, Date, console, process,
    require: (id) => {
      if (fixtures.has(id)) return fixtures.get(id);
      if (id.endsWith(".css")) return {};
      if (id.startsWith("@/")) return loadModule(resolve("src", id.slice(2)), fixtures, cache);
      if (id.startsWith(".")) {
        const fromDir = full.startsWith(fixtureDir) ? resolve("src/components") : dirname(full);
        return loadModule(resolve(fromDir, id), fixtures, cache);
      }
      return projectRequire(id);
    },
  }, { filename: full });
  return exportsObj;
}

async function renderDashboard(mode) {
  const fixtures = makeFixtures(mode);
  if (mode === "before") {
    fixtures.set("@/components/dashboard-stat-tile", loadModule(join(fixtureDir, "main-dashboard-stat-tile"), fixtures));
  }
  const pagePath = mode === "before" ? join(fixtureDir, "main-page") : resolve("src/app/(app)/dashboard/page");
  const { default: dashboard } = loadModule(pagePath, fixtures);
  const { AppShell } = loadModule(resolve("src/components/design/app-shell"), fixtures);
  const rendered = renderToStaticMarkup(
    h(AppShell, { sidebarProps: { userName: "Sofia Marini", userPlan: "Pro", applicationsCount: 42 } }, await dashboard()),
  );
  const cssFiles = mode === "before"
    ? ["src/app/globals.css", "src/components/design/user-workspace.css", "src/components/design/product-workspace.css", "src/components/design/company-logo.css", join(fixtureDir, "main-premium.css"), join(fixtureDir, "main-shell.css"), "src/components/ui-premium/legacy.css", join(fixtureDir, "main-dashboard.css")]
    : ["src/app/globals.css", "src/components/design/user-workspace.css", "src/components/design/product-workspace.css", "src/components/design/company-logo.css", "src/components/ui-premium/premium.css", "src/components/ui-premium/shell.css", "src/components/ui-premium/legacy.css", "src/app/(app)/dashboard/dashboard.css"];
  const client = await build({
    stdin: {
      contents: `import React from "react";import {hydrateRoot} from "react-dom/client";
import {DashboardActivityChart} from "./src/components/dashboard-activity-chart";
const trend=document.querySelector(".dash-trend .pm-pad");
if(trend) hydrateRoot(trend,<DashboardActivityChart weeks={${JSON.stringify(weeks)}} locale="it" />);`,
      resolveDir: process.cwd(), loader: "tsx",
    },
    bundle: true, jsx: "automatic", write: false, define: { "process.env.NODE_ENV": '"production"' },
  });
  return { rendered, css: buildDashboardFixtureCss(cssFiles, fixtureDir), clientJs: client.outputFiles[0].text };
}

async function main() {
  let browser;
  try { browser = await chromium.launch({ headless: true }); }
  catch {
    const pkg = (await import("@sparticuz/chromium")).default;
    pkg.setGraphicsMode = false;
    browser = await chromium.launch({ executablePath: await pkg.executablePath(), args: pkg.args, headless: true });
  }

  const chrome = `
html,body{margin:0;width:100%;min-height:100%}
.lavorai-app-shell{width:100%;min-width:100vw;height:auto!important;min-height:100vh;grid-template-rows:auto}
.lavorai-sidebar-desktop{height:auto!important;position:sticky;top:0;align-self:start}
.lavorai-main{overflow:visible!important;height:auto!important;min-height:100vh}
`;

  async function capture(mode, theme, width, height, name) {
    const { rendered, css, clientJs } = await renderDashboard(mode);
    const page = await browser.newPage({ deviceScaleFactor: width < 800 ? 2 : 1, reducedMotion: "reduce", hasTouch: width < 800 });
    await page.route("**/*", (route) => route.abort());
    await page.setViewportSize({ width, height });
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>${css}${chrome}</style><body class="lavorai-app-shell product-workspace">${rendered}<span data-fixture-label style="position:fixed;inset:auto auto 8px 12px;z-index:90;padding:2px 6px;border-radius:4px;background:#111;color:#888;font:9px system-ui;pointer-events:none">DATI DI ESEMPIO</span></body>`);
    if (theme === "light") await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
    await page.addScriptTag({ content: clientJs });
    await page.waitForSelector(".dash");
    await page.waitForTimeout(80);
    await page.screenshot({ path: join(out, `${name}.png`), fullPage: true, animations: "disabled" });
    await page.close();
  }

  await capture("before", "dark", 1440, 900, "dashboard_redesign_before_dark_desktop");
  await capture("before", "dark", 390, 844, "dashboard_redesign_before_dark_mobile");
  await capture("after", "dark", 1440, 900, "dashboard_redesign_after_dark_desktop");
  await capture("after", "light", 1440, 900, "dashboard_redesign_after_light_desktop");
  await capture("after", "dark", 390, 844, "dashboard_redesign_after_dark_mobile");
  await capture("after", "light", 390, 844, "dashboard_redesign_after_light_mobile");
  for (const width of [1280, 1024, 768]) {
    await capture("after", "dark", width, 900, `dashboard_layout_w${width}_dark`);
    await capture("after", "light", width, 900, `dashboard_layout_w${width}_light`);
  }

  await browser.close();
  console.log("PASS width screenshots written to", out);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
