/**
 * Full-page before (origin/main) / after (this branch) dashboard screenshots
 * with the same signed-in AppShell fixture data.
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

function makeFixtures(mode, { incompleteSetup = false } = {}) {
  const fixtures = new Map([
    ["@/lib/session", { getCurrentUser: async () => ({ id: "synthetic", name: "Sofia Marini", emailVerified: now, subscriptionStatus: "active" }) }],
    ["next-intl/server", { getLocale: async () => "it" }],
    ["next-intl", { useLocale: () => "it", useTranslations: () => (key) => ({ sectionWork: "Lavoro", sectionProfile: "Profilo", logout: "Esci" }[key] ?? key) }],
    ["next/navigation", { usePathname: () => "/dashboard" }],
    ["next-auth/react", { signOut: () => {} }],
    ["swr", { __esModule: true, default: () => ({}) }],
    ["@/components/auto-apply-toggle", { AutoApplyToggle: () => h("span", null, "Auto-apply") }],
    ["@/components/ui/shader-aurora-veil", { ShaderAuroraVeil: () => null }],
    ["@/lib/attention-repository", { getAttentionQueue: async () => ({ items: incompleteSetup ? [] : attentionItems }) }],
    ["@/lib/onboarding", { getOnboardingState: async () => incompleteSetup
      ? { hasVerifiedEmail: true, hasUploadedCv: true, hasSetPreferences: false }
      : { hasVerifiedEmail: true, hasUploadedCv: true, hasSetPreferences: true } }],
    ["@/lib/db", { prisma: {
      cVProfile: { findUnique: async () => profile },
      cVDocument: { findFirst: async () => ({ id: "cv1", originalFilename: "Sofia_Marini_CV.pdf", createdAt: now }) },
      application: { findMany: async ({ take }) => incompleteSetup ? [] : records.slice(0, take) },
    } }],
    ["@/lib/cv-profile-types", { rowToProfile: () => profile }],
    ["@/lib/dashboard-metrics-shared", {
      applicationStage: (r) => r.stage,
      getApplicationStageCounts: async () => ({ total: incompleteSetup ? 0 : 135, stages: Object.fromEntries(STAGE_ORDER.map((stage, i) => [stage, incompleteSetup ? 0 : stage === "sent" ? 42 : stage === "sent_unverified" ? 13 : i === 0 ? 2 : i + 3])) }),
      getRecruiterReplies: async () => incompleteSetup ? 0 : 9, getInterviewInvites: async () => incompleteSetup ? 0 : 3, getOffers: async () => incompleteSetup ? 0 : 1, getMatchingOpportunityCount: async () => incompleteSetup ? 0 : 24,
      getDashboardTimeSeries: async () => ({
        daily: {
          confirmed: incompleteSetup ? Array(30).fill(0) : daily([1, 0, 0, 2, 0, 1, 0, 0, 0, 3, 0, 1, 0, 0, 0, 2, 0, 0, 0, 1, 0, 1, 0, 2, 0, 2]),
          replies: incompleteSetup ? Array(30).fill(0) : daily([0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 2, 0, 1, 0, 0, 1, 1]),
          interviews: incompleteSetup ? Array(30).fill(0) : daily([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1]),
        },
        weeks: incompleteSetup ? weeks.map((w) => ({ ...w, sent: 0, replies: 0 })) : weeks,
      }),
    }],
    ["@/components/new-search-button", { NewSearchButton: () => h("a", { href: "/discover", className: "pm-btn-primary" }, "Nuova ricerca") }],
    ["@/components/welcome-modal", { WelcomeModal: () => null }],
    ["@/components/dashboard-live-refresh", { DashboardLiveRefresh: () => null }],
    ["@/components/post-login-checkout", { PostLoginCheckout: () => null }],
    ["next/link", { __esModule: true, default: ({ children, ...props }) => h("a", props, children) }],
  ]);
  if (mode === "before") {
    fixtures.set("./dashboard.css", {});
  }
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
        // Fixtures copied under /tmp must resolve relative imports against the real src tree.
        const fromDir = full.startsWith(fixtureDir) ? resolve("src/components") : dirname(full);
        return loadModule(resolve(fromDir, id), fixtures, cache);
      }
      return projectRequire(id);
    },
  }, { filename: full });
  return exportsObj;
}

async function renderDashboard(mode, options = {}) {
  const fixtures = makeFixtures(mode, options);
  // Summary already includes the paper thumbnail; keep the full document out of the overview card.
  fixtures.set("@/components/dashboard-cv-preview", {
    DashboardCvPreview: ({ summary }) => h("div", { id: "cv-preview-root", className: "dash-cv-trigger" }, summary, h("span", { className: "dash-cv-action" }, "Anteprima CV")),
  });

  if (mode === "before") {
    // Point DashboardStatTile at main's implementation.
    const mainTile = loadModule(join(fixtureDir, "main-dashboard-stat-tile"), fixtures);
    fixtures.set("@/components/dashboard-stat-tile", mainTile);
  }

  const pagePath = mode === "before" ? join(fixtureDir, "main-page") : resolve("src/app/(app)/dashboard/page");
  const { default: dashboard } = loadModule(pagePath, fixtures);
  const { AppShell } = loadModule(resolve("src/components/design/app-shell"), fixtures);
  const rendered = renderToStaticMarkup(
    h(AppShell, { sidebarProps: { userName: "Sofia Marini", userPlan: "Pro", applicationsCount: options.incompleteSetup ? 0 : 42 } }, await dashboard()),
  );

  const cssFiles = mode === "before"
    ? [
        "src/app/globals.css",
        "src/components/design/user-workspace.css",
        "src/components/design/product-workspace.css",
        "src/components/design/company-logo.css",
        join(fixtureDir, "main-premium.css"),
        join(fixtureDir, "main-shell.css"),
        "src/components/ui-premium/legacy.css",
        join(fixtureDir, "main-dashboard.css"),
      ]
    : [
        "src/app/globals.css",
        "src/components/design/user-workspace.css",
        "src/components/design/product-workspace.css",
        "src/components/design/company-logo.css",
        "src/components/ui-premium/premium.css",
        "src/components/ui-premium/shell.css",
        "src/components/ui-premium/legacy.css",
        "src/app/(app)/dashboard/dashboard.css",
      ];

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
  // Prefer bundled Playwright Chromium locally; fall back to @sparticuz on slim hosts.
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch {
    const pkg = (await import("@sparticuz/chromium")).default;
    pkg.setGraphicsMode = false;
    browser = await chromium.launch({ executablePath: await pkg.executablePath(), args: pkg.args, headless: true });
  }

  const fixtureChrome = `
html,body{margin:0;width:100%;min-height:100%}
.lavorai-app-shell{width:100%;min-width:100vw;height:auto!important;min-height:100vh;grid-template-rows:auto}
.lavorai-sidebar-desktop{height:auto!important;position:sticky;top:0;align-self:start}
.lavorai-main{overflow:visible!important;height:auto!important;min-height:100vh}
`;

  async function openFixture(mode, theme, width, height, options = {}) {
    const { rendered, css, clientJs } = await renderDashboard(mode, options);
    const page = await browser.newPage({ deviceScaleFactor: width < 800 ? 2 : 1, reducedMotion: "reduce", hasTouch: width < 800 });
    await page.route("**/*", (route) => route.abort());
    await page.setViewportSize({ width, height });
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>${css}
${fixtureChrome}
</style><body class="lavorai-app-shell product-workspace">${rendered}<span data-fixture-label style="position:fixed;inset:auto auto 8px 12px;z-index:90;padding:2px 6px;border-radius:4px;background:var(--pm-page,#111);color:var(--pm-muted,#888);font:9px system-ui;pointer-events:none">DATI DI ESEMPIO</span></body>`);
    if (theme === "light") await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
    await page.addScriptTag({ content: clientJs });
    await page.waitForSelector(".dash");
    await page.waitForTimeout(100);
    return page;
  }

  async function capture(mode, theme, width, height, name, options: { incompleteSetup?: boolean; fullPage?: boolean } = {}) {
    const page = await openFixture(mode, theme, width, height, options);
    await page.screenshot({
      path: join(out, `${name}.png`),
      fullPage: options.fullPage !== false,
      animations: "disabled",
    });
    await page.close();
  }

  async function captureClip(selector, name, { theme = "dark", width = 1440, height = 1100 } = {}) {
    const page = await openFixture("after", theme, width, height);
    const panel = page.locator(selector).first();
    await panel.scrollIntoViewIfNeeded();
    await page.waitForTimeout(60);
    const box = await panel.boundingBox();
    if (!box || box.width < 80) throw new Error(`${name} clip too small: ${JSON.stringify(box)}`);
    await page.screenshot({
      path: join(out, `${name}.png`),
      animations: "disabled",
      clip: {
        x: Math.max(0, box.x - 12),
        y: Math.max(0, box.y - 12),
        width: Math.min(box.width + 24, width - Math.max(0, box.x - 12)),
        height: Math.min(box.height + 24, height * 2),
      },
    });
    await page.close();
  }

  await capture("before", "dark", 1440, 900, "dashboard_redesign_before_dark_desktop");
  await capture("before", "light", 1440, 900, "dashboard_redesign_before_light_desktop");
  await capture("before", "dark", 390, 844, "dashboard_redesign_before_dark_mobile");
  await capture("before", "light", 390, 844, "dashboard_redesign_before_light_mobile");
  await capture("after", "dark", 1440, 900, "dashboard_redesign_after_dark_desktop");
  await capture("after", "light", 1440, 900, "dashboard_redesign_after_light_desktop");
  await capture("after", "dark", 390, 844, "dashboard_redesign_after_dark_mobile");
  await capture("after", "light", 390, 844, "dashboard_redesign_after_light_mobile");
  await capture("after", "dark", 1440, 900, "dashboard_incomplete_setup_stepper", { incompleteSetup: true });

  for (const width of [1440, 1280, 1024, 768, 430, 390]) {
    const height = width < 800 ? 844 : 900;
    for (const theme of ["dark", "light"] as const) {
      await capture("after", theme, width, height, `dashboard_fit_w${width}_${theme}`);
      // Viewport (not full-page) so the fixed mobile bottom nav is judged in place.
      if (width <= 430) {
        await capture("after", theme, width, height, `dashboard_fit_viewport_w${width}_${theme}`, { fullPage: false });
      }
    }
  }
  await capture("after", "dark", 390, 844, "dashboard_fit_incomplete_w390_dark", { incompleteSetup: true });
  await capture("after", "light", 1024, 900, "dashboard_fit_incomplete_w1024_light", { incompleteSetup: true });

  await captureClip(".dash-feed .pm-activity, .dash-feed", "dashboard_activity_closeup");
  await captureClip(".dash-feed .pm-activity-body, .dash-feed", "dashboard_activity_bottom_closeup", { width: 1440 });
  await captureClip("section.dash-activity", "dashboard_recent_apps_logos_closeup");
  await captureClip("section.dash-activity", "dashboard_recent_apps_w1024_closeup", { width: 1024, height: 900 });
  await captureClip(".dash-kpis", "dashboard_kpi_pair_w390_closeup", { width: 390, height: 844 });
  await captureClip("section.dash-cv-panel", "dashboard_cv_card_closeup");
  await captureClip(".pm-sidebar-brand, .lavorai-logo", "dashboard_sidebar_logo_closeup");

  // Assert styled fit: brand, initials, activity rows intact, KPI values aligned, titles not word-broken.
  {
    const page = await openFixture("after", "dark", 1440, 1100);
    const brand = await page.locator(".pm-sidebar-brand a, .lavorai-logo").first().evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        textDecoration: cs.textDecorationLine || cs.textDecoration,
        display: cs.display,
        alignItems: cs.alignItems,
      };
    });
    if (brand.textDecoration.includes("underline")) {
      throw new Error(`Sidebar logo still underlined in styled fixture: ${JSON.stringify(brand)}`);
    }
    if (!brand.display.includes("flex") || brand.alignItems !== "center") {
      throw new Error(`Sidebar logo not flex-centered: ${JSON.stringify(brand)}`);
    }
    const logos = await page.locator("section.dash-activity .company-logo").evaluateAll((nodes) =>
      nodes.map((el) => {
        const cs = getComputedStyle(el);
        const img = el.querySelector("img.company-logo__img") as HTMLImageElement | null;
        return {
          display: cs.display,
          alignItems: cs.alignItems,
          justifyContent: cs.justifyContent,
          imgOpacity: img ? getComputedStyle(img).opacity : null,
          imgLoaded: img?.getAttribute("data-loaded"),
        };
      }),
    );
    if (logos.length < 1) throw new Error("Expected company logos in Ultime candidature");
    for (const logo of logos) {
      if (!logo.display.includes("flex") || logo.alignItems !== "center" || logo.justifyContent !== "center") {
        throw new Error(`Company logo not centered: ${JSON.stringify(logo)}`);
      }
      if (logo.imgOpacity !== "0" && logo.imgLoaded !== "true") {
        throw new Error(`Failed company icon must stay hidden over initials: ${JSON.stringify(logo)}`);
      }
    }
    const activityFit = await page.locator(".dash-feed .pm-activity-list > li").evaluateAll((nodes) => {
      const body = document.querySelector(".dash-feed .pm-activity-body") as HTMLElement | null;
      if (!body) return { ok: false, reason: "missing body" };
      const br = body.getBoundingClientRect();
      return nodes.map((li) => {
        const r = li.getBoundingClientRect();
        return {
          text: (li.textContent || "").trim().slice(0, 40),
          fullyVisible: r.top >= br.top - 1 && r.bottom <= br.bottom + 1,
          clippedPx: Math.max(0, r.bottom - br.bottom),
        };
      });
    });
    const clipped = (activityFit as any[]).filter((row) => row.clippedPx > 1);
    if (clipped.length) throw new Error(`Activity rows clipped mid-row: ${JSON.stringify(clipped)}`);
    await page.close();
  }

  async function assertRecentAppsNoOverlap(width: number) {
    const page = await openFixture("after", "dark", width, width < 800 ? 844 : 900);
    const rows = await page.locator("section.dash-activity .dash-app-row, section.dash-activity .pm-row").evaluateAll((nodes) =>
      nodes.map((row) => {
        const logo = row.querySelector(".dash-app-logo, .company-logo") as HTMLElement | null;
        const status = row.querySelector(".dash-app-status, .pm-pill") as HTMLElement | null;
        const title = row.querySelector(".pm-row-text strong") as HTMLElement | null;
        if (!logo || !status || !title) return { ok: false, reason: "missing parts" };
        const a = logo.getBoundingClientRect();
        const b = status.getBoundingClientRect();
        const overlap = !(a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5);
        const tcs = getComputedStyle(title);
        return {
          ok: !overlap,
          overlap,
          gap: Math.round(b.left - a.right),
          statusText: (status.textContent || "").trim(),
          titleLines: Math.round(title.getBoundingClientRect().height / (parseFloat(tcs.lineHeight) || 16)),
          overflowWrap: tcs.overflowWrap,
        };
      }),
    );
    for (const row of rows) {
      if (!row.ok) throw new Error(`Recent apps logo/status overlap at ${width}: ${JSON.stringify(row)}`);
      if (row.titleLines > 2) throw new Error(`Recent app title wraps too hard at ${width}: ${JSON.stringify(row)}`);
      if (row.overflowWrap === "anywhere") throw new Error(`Title still uses overflow-wrap:anywhere at ${width}`);
    }
    await page.locator("section.dash-activity").screenshot({
      path: join(out, `dashboard_recent_apps_w${width}_closeup.png`),
      animations: "disabled",
    });
    await page.close();
  }

  await assertRecentAppsNoOverlap(1024);
  await assertRecentAppsNoOverlap(1280);
  await assertRecentAppsNoOverlap(390);

  {
    const page = await openFixture("after", "dark", 390, 844);
    const kpiPair = await page.locator(".dash-stat-value").evaluateAll((nodes) => {
      const tops = nodes.slice(0, 2).map((el) => Math.round(el.getBoundingClientRect().top));
      return { tops, delta: Math.abs(tops[0] - tops[1]) };
    });
    if (kpiPair.delta > 2) throw new Error(`KPI value tops misaligned on phone: ${JSON.stringify(kpiPair)}`);
    // Fixture uses document scroll (main overflow visible). Scroll the window, then the last card must clear the fixed nav.
    const clearance = await page.evaluate(() => {
      const last = document.querySelector(".dash-cv-panel") as HTMLElement | null;
      const nav = document.querySelector(".lavorai-mobile-bottom-nav") as HTMLElement | null;
      const dash = document.querySelector(".dash") as HTMLElement | null;
      if (!last || !nav || !dash) return { ok: false, reason: "missing" };
      window.scrollTo(0, document.documentElement.scrollHeight);
      const lr = last.getBoundingClientRect();
      const nr = nav.getBoundingClientRect();
      const padBottom = parseFloat(getComputedStyle(dash).paddingBottom) || 0;
      return {
        ok: lr.bottom <= nr.top + 10,
        lastBottom: lr.bottom,
        navTop: nr.top,
        padBottom,
        scrollHeight: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
      };
    });
    if (!clearance.ok) throw new Error(`Last dashboard card cannot scroll clear of bottom nav: ${JSON.stringify(clearance)}`);
    await page.screenshot({ path: join(out, "dashboard_fit_viewport_w390_bottom_dark.png"), fullPage: false, animations: "disabled" });
    await page.close();
  }

  await browser.close();
  console.log("PASS before/after full-page screenshots written to", out);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
