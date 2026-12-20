import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { chromium } from "playwright";
import chromiumBinary from "@sparticuz/chromium";
import { aggregateAdminPreferences } from "../src/lib/admin-preference-metrics";
import { ADMIN_ROLE_TAXONOMY, classifyAdminRole, normalizeAdminRole } from "../src/lib/admin-role-taxonomy";
import { isAdmin, isTestAccount } from "../src/lib/admin";

function loadModule(path: string, dependencies: Record<string, unknown>) {
  const code = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText;
  const module = { exports: {} as Record<string, any> };
  vm.runInNewContext(code, {
    module, exports: module.exports, Date, Map, Set, URLSearchParams,
    require(id: string) { assert.ok(id in dependencies, `Unexpected dependency ${id}`); return dependencies[id]; },
  }, { filename: path });
  return module.exports;
}
const Link = { __esModule: true, default: ({ scroll: _scroll, ...props }: any) => React.createElement("a", props) };
const peakKpi = loadModule("src/components/ui-premium/peak-kpi.tsx", {
  "react/jsx-runtime": jsx, "next/link": Link, "./chart-path": loadModule("src/components/ui-premium/chart-path.ts", {}),
});
const ui = loadModule("src/app/(app)/admin/_ui.tsx", {
  "react/jsx-runtime": jsx, "next/link": Link, "./_chart-hover": { ChartHover: () => null }, "@/components/ui-premium/peak-kpi": peakKpi,
});
const { AdminPreferenceKpis } = loadModule("src/app/(app)/admin/product/_preference-kpis.tsx", {
  "react/jsx-runtime": jsx, "../_ui": ui, "next/link": Link,
});
const user = (id: string, roles: unknown, email = `${id}@work-mail.invalid`) => ({
  id, email, preferences: roles === undefined ? null : { rolesJson: typeof roles === "string" ? roles : JSON.stringify(roles) },
});
const privateText = "PRIVATE HEALTH INFORMATION";
const fixtures = [
  user("one", [" Graphic   designer ", "graphic designer", "Ｇｒａｐｈｉｃ　ｄｅｓｉｇｎｅｒ", "Visual designer", "Software engineer", privateText, privateText.toLowerCase()]),
  user("one", ["Graphic designer"]),
  user("two", ["Graphic designer", "Data analyst"]),
  user("three", undefined), user("four", []), user("five", ["", "  ", "\n"]),
  user("six", "{broken"), user("seven", { role: "Graphic designer" }), user("eight", [null, 4, {}]),
  user("nine", ["Account manager", null, " "]),
  user("ten", [privateText, "private.person@work-mail.invalid", "Software engineer at Private Person"]),
];
const report = aggregateAdminPreferences(fixtures);
assert.equal(report.totalUsers, 10, "Deduplicate users before calculating the denominator");
assert.equal(report.withRoles, 4);
assert.equal(report.coveragePercent, 40);
assert.equal(report.withoutRoles, 6);
assert.equal(report.missingPreferences, 1);
assert.equal(report.emptyRoles, 2);
assert.equal(report.invalidWithoutRoles, 3);
assert.equal(report.invalidRoleData, 4, "Mixed arrays keep valid roles and disclose invalid entries");
assert.equal(report.classifiedUsers, 3);
assert.equal(report.classificationPercent, 30);
assert.equal(report.unclassifiedUsers, 2);
assert.equal(report.unclassifiedOnlyUsers, 1);
assert.equal(report.unclassifiedPairs, 4);
assert.deepEqual(report.roles.find((row) => row.role === "Graphic designer"), { role: "Graphic designer", users: 2, percent: 20 });
assert.equal(report.areas.find((row) => row.area === "Design e creatività")?.users, 2, "Deduplicate several roles in one area per user");
assert.equal(report.sectors.collected, false);
assert.equal(report.sectors.missingUsers, 10);
const serialized = JSON.stringify(report);
for (const secret of [privateText.toLowerCase(), "work-mail.invalid", "Private Person", "{broken", '"id":', '"email":']) {
  assert.ok(!serialized.toLowerCase().includes(secret.toLowerCase()), `Aggregate leaked ${secret}`);
}

const allLabels = Object.values(ADMIN_ROLE_TAXONOMY).flat().map(normalizeAdminRole);
assert.equal(new Set(allLabels).size, allLabels.length, "A role must map to exactly one area");
assert.equal(classifyAdminRole("Graphic designer with personal notes"), null);
assert.equal(classifyAdminRole("Graphic designer / Data analyst"), null, "Do not split or guess composite free text");
assert.equal(classifyAdminRole("Any role"), null);
assert.equal(classifyAdminRole("Frontend developer")?.role, "Frontend developer");
assert.equal(classifyAdminRole("Front-end developer")?.role, "Front-end developer", "Do not silently merge aliases");
assert.equal(classifyAdminRole("<script>alert(1)</script>"), null);
assert.equal(classifyAdminRole("Graphic\u200b designer"), null, "Unrecognized Unicode remains unclassified");
const multi = aggregateAdminPreferences([user("multi", ["Graphic designer", "Software engineer"])]);
assert.equal(multi.roles.reduce((total, row) => total + row.percent, 0), 200);
assert.equal(multi.areas.reduce((total, row) => total + row.percent, 0), 200);
const empty = aggregateAdminPreferences([]);
assert.equal(empty.coveragePercent, 0);
assert.equal(empty.classificationPercent, 0);
assert.deepEqual(empty.roles, []);
assert.deepEqual(empty.areas, []);
assert.equal(empty.sectors.missingUsers, 0);
assert.equal(aggregateAdminPreferences([user("null", "null")]).invalidWithoutRoles, 1);

async function main() {
  const raw = [
    ...Array.from({ length: 501 }, (_, i) => user(`regular-${i}`, ["Graphic designer"])),
    user("seed", ["Data analyst"], "test@lavorai.it"),
    user("automated", ["Graphic designer"], "e2e-run@work-mail.invalid"),
    user("founder", ["Graphic designer"], "umberto.geraci0+kpi@googlemail.com"),
    user("disposable", ["Graphic designer"], "someone@mailinator.com"),
  ];
  const queries: any[] = [];
  const { loadAdminPreferenceReport } = loadModule("src/lib/admin-preference-report.ts", {
    "@/lib/db": { prisma: { user: { findMany: async (query: any) => {
      queries.push(query); return query.take ? raw.slice(0, query.take) : raw;
    } } } },
    "@/lib/admin": { isTestAccount }, "@/lib/admin-preference-metrics": { aggregateAdminPreferences },
  });
  const real = await loadAdminPreferenceReport();
  assert.equal(real.totalUsers, 501, "Full all-time cohort, including users beyond 500");
  assert.equal(real.excludedInternalUsers, 4);
  assert.equal(real.internalUsers, 0);
  assert.equal(real.roles.find((row: any) => row.role === "Data analyst"), undefined, "Exclude internal-domain accounts by default");
  const all = await loadAdminPreferenceReport(true);
  assert.equal(all.totalUsers, 505);
  assert.equal(all.internalUsers, 4);
  assert.equal(all.realUsers, 501);
  assert.equal(all.excludedInternalUsers, 0);
  assert.equal(JSON.stringify(queries[0]), JSON.stringify({ select: { id: true, email: true, preferences: { select: { rolesJson: true } } } }));
  assert.ok(!JSON.stringify(all).includes("@"));
  assert.ok(!JSON.stringify(all).includes("regular-"));

  const roleLabels = Object.values(ADMIN_ROLE_TAXONOMY).flatMap(group => group.slice(0, 3));
  const rich = aggregateAdminPreferences(roleLabels.map((role, i) => user(`role-${i}`, [role])));
  const { ActivationEvidence } = loadModule("src/components/activation-evidence.tsx", { "react/jsx-runtime": jsx });
  const activationFixture = {
    cohort: 59, stages: Array.from({ length: 5 }, (_, index) => ({ index, completed: 50 - index * 10, entering: 59 - index * 10, withoutEvidence: 9 })),
    firstConfirmed: 24, recruiterResponse: 12, unverifiedLegacy: 3,
    observations: { card: 12, googleStarts: 20, googleFailures: null },
  };
  let viewer: { email: string } | null = null;
  const reads: string[] = [];
  let periodQuery: any;
  let preferenceFixture: typeof rich | undefined;
  const growth = { applications: [], currentUsers: [], cvUploaded: 0, onboarded: 0, delivered: 0, confirmed: 0, appByStatus: [["queued", 10], ["sent", 33], ["failed", 6], ["needs_answers", 12], ["pending_review", 14], ["rejected", 2], ["not_submitted", 11], ["needs_user_input", 5]], verified: 0, firstApplication: 0 };
  const { default: ProductPage } = loadModule("src/app/(app)/admin/product/page.tsx", {
    "react/jsx-runtime": jsx, "next/link": Link, "./product.css": {},
    "next/navigation": { notFound: () => { throw new Error("NOT_FOUND"); } },
    "@/lib/session": { getCurrentUser: async () => viewer }, "@/lib/admin": { isAdmin },
    "@/lib/admin-growth-metrics": {
      adminPeriod: (query: any) => { periodQuery = query; return query; },
      loadAdminGrowthMetrics: async () => { reads.push("growth"); return growth; },
    },
    "@/lib/activation-evidence": { loadActivationEvidence: async () => activationFixture },
    "@/components/activation-evidence": { ActivationEvidence },
    "@/lib/admin-preference-report": { loadAdminPreferenceReport: async (include: boolean) => { reads.push(`preferences:${include}`); return include ? all : preferenceFixture ?? real; } },
    "./_preference-kpis": { AdminPreferenceKpis }, "../_ui": ui,
    "../_growth-ui": { GrowthHeader: () => React.createElement(ui.PageTitle, { title: "Product", actions: React.createElement("button", { className: "adm-btn" }, "Ultimi 30 giorni") }) },
    "lucide-react": { FileText: () => null, Send: () => null, ShieldCheck: () => null, UserRoundCheck: () => null },
  });
  await assert.rejects(ProductPage({}), /NOT_FOUND/);
  viewer = { email: "ordinary@work-mail.invalid" };
  await assert.rejects(ProductPage({}), /NOT_FOUND/);
  assert.deepEqual(reads, [], "Anonymous/non-admin access must not query either report");
  viewer = { email: "umbertogeraci0@gmail.com" };
  const query = { range: "custom", from: "2026-09-01", to: "2026-09-30" };
  const pageHtml = renderToStaticMarkup(await ProductPage({ searchParams: Promise.resolve(query) }));
  assert.deepEqual(reads, ["growth", "preferences:false"]);
  assert.ok(pageHtml.includes("peak-kpi-card"));
  assert.deepEqual(periodQuery, query, "Keep existing signup-period filters for existing product metrics");
  assert.ok(pageHtml.includes("range=custom&amp;from=2026-09-01&amp;to=2026-09-30&amp;includeTest=1#preferenze"));
  const allHtml = renderToStaticMarkup(await ProductPage({ searchParams: Promise.resolve({ ...query, includeTest: "1" }) }));
  assert.ok(allHtml.includes("Inclusi 501 utenti reali e 4 account interni/test"));
  assert.ok(allHtml.includes("range=custom&amp;from=2026-09-01&amp;to=2026-09-30#preferenze"));
  assert.equal(reads.at(-1), "preferences:true");

  assert.ok(pageHtml.includes("Sconosciuto"), "Missing observations never render as zero");
  for (const [status] of growth.appByStatus) assert.ok(pageHtml.includes(status), status);
  const paginationQuery = { ...query, includeTest: "1", areasPage: "2" };
  const rankingPage = (rolesPage?: string) => renderToStaticMarkup(React.createElement(AdminPreferenceKpis, {
    metrics: rich, includeTest: true, query: { ...paginationQuery, rolesPage },
  }));
  assert.ok(rankingPage().includes("includeTest=1&amp;areasPage=2&amp;rolesPage=2#ruoli"));
  assert.ok(rankingPage("2").includes("includeTest=1&amp;areasPage=2#ruoli"));
  assert.equal((rankingPage("2").match(/<li>/g) ?? []).length, 8);
  assert.equal(rankingPage("not-a-number"), rankingPage());
  assert.ok(rankingPage("99999").includes("Pagina precedente: Ruolo"));

  const { AppSidebar } = loadModule("src/components/design/sidebar.tsx", {
    "react/jsx-runtime": jsx, "next/link": Link,
    swr: { __esModule: true, default: () => ({ data: { autoApplyToday: 0, autoApplyRemaining: 10 } }) },
    "@/components/logo": { Logo: () => null }, "next/navigation": { usePathname: () => "/admin/product" },
    "next-auth/react": { signOut: () => { throw new Error("No actions in render tests"); } },
    "next-intl": { useLocale: () => "it", useTranslations: () => (key: string) => key },
    "lucide-react": { LogOut: () => null, Settings: () => null, Sparkles: () => null },
    "@/components/ui-premium/nav-icons": { navIcon: () => () => null },
    "@/lib/workspace-navigation": loadModule("src/lib/workspace-navigation.ts", {}),
    "@/lib/utils": { cn: (...values: unknown[]) => values.filter(Boolean).join(" ") },
    "@/components/auto-apply-toggle": { AutoApplyToggle: () => null },
  });
  const adminNav = renderToStaticMarkup(React.createElement(AppSidebar, { isAdmin: true }));
  const regularNav = renderToStaticMarkup(React.createElement(AppSidebar, { isAdmin: false }));
  assert.ok(adminNav.includes('href="/admin/product" aria-current="page"'), "Product is discoverable and selected in the actual admin sidebar");
  assert.ok(!regularNav.includes('href="/admin/product"'), "Product navigation remains administrator-only");

  const html = renderToStaticMarkup(React.createElement(AdminPreferenceKpis, { metrics: report, includeTest: false,
    actions: React.createElement("a", { href: "#preferenze", className: "adm-btn" }, "Preferenze: includi test"),
  }));
  for (const copy of ["Ruoli salvati nelle preferenze", "Aree professionali derivate dai ruoli", "Non classificati: 2 utenti", "superare il 100%", "Non raccolti", "suggerimenti AI", "20%", "iscritti in qualsiasi data"]) assert.ok(html.includes(copy), copy);
  assert.ok(html.includes("width:20%"), "Chart width uses all users, including missing preferences");
  for (const secret of [privateText, "private.person", "Private Person", "Software engineer at"]) assert.ok(!html.includes(secret));
  const emptyHtml = renderToStaticMarkup(React.createElement(AdminPreferenceKpis, { metrics: empty, includeTest: false }));
  assert.ok(emptyHtml.includes("Nessun utente nella base selezionata"));
  assert.ok(!/NaN|Infinity/.test(emptyHtml));
  const missingHtml = renderToStaticMarkup(React.createElement(AdminPreferenceKpis, { metrics: aggregateAdminPreferences([user("missing", undefined)]), includeTest: false }));
  assert.ok(missingHtml.includes("1 senza preferenze salvate"));
  const unknownHtml = renderToStaticMarkup(React.createElement(AdminPreferenceKpis, { metrics: aggregateAdminPreferences([user("unknown", [privateText])]), includeTest: false }));
  assert.ok(unknownHtml.includes("1 con sole voci fuori catalogo"));
  assert.ok(!unknownHtml.includes(privateText));

  // Opt-in local fixture preview: only synthetic data, no application server or DB.
  if (process.env.ADMIN_KPI_PREVIEW_DIR) {
    mkdirSync(process.env.ADMIN_KPI_PREVIEW_DIR, { recursive: true });
    const layout = readFileSync("src/app/(app)/admin/layout.tsx", "utf8");
    const styles = layout.split("<style>{`")[1].split("`}</style>")[0];
    for (const [name, body] of [["populated", html], ["empty", emptyHtml], ["unknown", unknownHtml]]) {
      writeFileSync(`${process.env.ADMIN_KPI_PREVIEW_DIR}/${name}.html`, `<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>Admin KPI synthetic fixture</title><style>:root{--bg-elev:#161b22;--bg-sunken:#10151b;--border-ds:#303841;--fg:#f1f5f9;--fg-muted:#b3bdc9;--fg-subtle:#98a4b3;--primary:154 65% 48%}*{box-sizing:border-box}body{margin:0;background:#0d1117;color:var(--fg);font-family:Arial,sans-serif}h2,h3,p{margin:0}${styles}</style><div class="adm-root"><main class="adm-content"><div class="adm-page">${body}</div></main></div></html>`);
    }
  }
  if (process.env.ADMIN_PRODUCT_VIEWPORT_DIR) {
    const dir = process.env.ADMIN_PRODUCT_VIEWPORT_DIR;
    mkdirSync(dir, { recursive: true });
    const adminSrc = "src/app/(app)/admin";
    const chrome = readFileSync(`${adminSrc}/layout.tsx`, "utf8").split("<style>{`")[1].split("`}</style>")[0];
    const styles = [`${adminSrc}/admin-density.css`, "src/components/ui-premium/peak-kpi.css", `${adminSrc}/product/product.css`].map(path => readFileSync(path, "utf8")).join("\n");
    preferenceFixture = rich;
    const browser = await chromium.launch({ executablePath: await chromiumBinary.executablePath(), args: chromiumBinary.args, headless: true });
    try {
      const tab = await browser.newPage();
      for (const [width, height] of [[1440, 900], [1366, 768], [1280, 800], [390, 844], [320, 740]]) {
        await tab.setViewportSize({ width, height });
        await tab.route("**/*", async route => {
          const url = new URL(route.request().url());
          if (url.origin !== "https://product.invalid" || url.pathname !== "/admin/product") return route.abort();
          const product = renderToStaticMarkup(await ProductPage({ searchParams: Promise.resolve(Object.fromEntries(url.searchParams)) }));
          await route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
            :root{--bg-elev:#181e29;--bg-sunken:#111620;--border-ds:#303a49;--fg:#f4f6fb;--fg-muted:#c1cada;--fg-subtle:#a1acc1;--primary:154 64% 57%;--font-mono:monospace}
            *{box-sizing:border-box}body{margin:0;background:#10141d;color:var(--fg);font:14px Arial,sans-serif}
            h2,h3,p{margin:0}.fixture-sidebar{position:fixed;inset:0 auto 0 0;width:235px;background:#141a25;border-right:1px solid var(--border-ds);padding:24px;color:var(--fg-muted)}
            .fixture-shell{margin-left:235px}.fixture-banner{height:44px;padding:12px 18px;border-bottom:1px solid var(--border-ds)}
            @media(max-width:1023px){.fixture-sidebar{display:none}.fixture-shell{margin-left:0}}
            ${chrome} ${styles}
            </style><aside class="fixture-sidebar"><b>LavorAI / Admin</b><p style="margin-top:24px">Panoramica</p><p style="margin-top:14px">Utenti</p><p style="margin-top:14px;color:hsl(var(--primary))">Product</p></aside><div class="fixture-shell"><div class="fixture-banner">Console amministrazione · Dati di prova</div><div class="adm-root"><main class="adm-content">${product}</main></div></div></html>` });
        });
        await tab.goto("https://product.invalid/admin/product?range=custom&from=2026-09-01&to=2026-09-30");
        const layout = await tab.locator(".product-page").evaluate(root => {
          const selectors = [".product-overview", ".product-preference-kpis", "#ruoli", "#aree"];
          return {
            x: Math.max(document.documentElement.scrollWidth - innerWidth, ...selectors.map(s => {const e = root.querySelector(s)!; return e.scrollWidth - e.clientWidth;})),
            bottom: Math.max(...selectors.map(s => root.querySelector(s)!.getBoundingClientRect().bottom)),
            measurable: root.querySelector(".product-signals")!.getBoundingClientRect().width > 0,
          };
        });
        assert.ok(layout.x <= 1, `Horizontal overflow at ${width}: ${JSON.stringify(layout)}`);
        assert.ok(layout.measurable);
        if (width >= 1280) assert.ok(layout.bottom <= height, `Main Product content below fold at ${width}×${height}: ${JSON.stringify(layout)}`);
        if (width === 1366 || width === 390) await tab.screenshot({path: `${dir}/product-${width}.png`, fullPage: true});
        if (width === 1366) {
          const roles = tab.getByRole("list", { name: "Ruolo", exact: true });
          const first = await roles.innerText();
          await tab.getByRole("link", { name: "Pagina successiva: Ruolo", exact: true }).click();
          assert.match(tab.url(), /range=custom.*rolesPage=2#ruoli/);
          assert.notEqual(await roles.innerText(), first, "Next page must reveal different roles");
          await tab.getByRole("link", { name: "Pagina precedente: Ruolo", exact: true }).click();
          assert.equal(await roles.innerText(), first);
        }
        await tab.unroute("**/*");
      }
    } finally { await browser.close(); }
    console.log("Product Chromium checks passed at 1440, 1366, 1280, 390 and 320 px.");
  }
  console.log("Admin preference KPIs passed: distinct-user/area deduplication, normalization, missing/invalid/unknown coverage, privacy-safe classification, full cohort, unchanged test-account policy, auth-before-query, retained period filters and SSR rendering.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
