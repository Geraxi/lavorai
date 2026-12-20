import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { chromium } from "playwright";

const h = React.createElement;
const now = new Date();
const users = Array.from({ length: 14 }, (_, index) => ({
  id: `fixture-${index}`,
  email: `synthetic-user-with-a-very-long-address-${index}@example.invalid`,
  name: "Synthetic user with a deliberately long display name",
  tier: "pro_plus",
  emailVerified: now,
  createdAt: now,
  lastLoginAt: now,
  onboardedAt: now,
  subscriptionStatus: "active",
  signupUtmSource: "example-source-label-that-would-overflow",
  _count: { applications: 4, cvDocuments: 1 },
  preferences: { dailyCap: 1, matchMin: 70, autoApplyMode: "hybrid" },
  cvProfile: null,
}));

const mocks = new Map<string, unknown>([
  ["@/lib/session", { getCurrentUser: async () => ({ email: "fixture-admin@example.invalid" }) }],
  ["@/lib/admin", { isAdmin: () => true, isTestAccount: () => false }],
  ["@/lib/db", { prisma: {
    user: { findMany: async () => users, count: async () => users.length },
    application: { findMany: async () => [], groupBy: async () => [] },
  } }],
  ["@/lib/auto-apply-selection", {
    autoApplySelectionIssues: () => [], currentPaidPlanWhere: () => ({}), isCurrentPaidPlan: () => true,
  }],
  ["@/lib/admin-billing-readiness", { adminBillingReadiness: () => ({ tone: "good", label: "Attivo", title: "Attivo" }) }],
  ["@/components/admin-repair-applications", { AdminRepairApplications: () => null }],
  ["@/components/h-scroll", {
    HScroll: ({ children, className }: React.PropsWithChildren<{ className: string }>) =>
      h("div", { className, style: { display: "flex", overflowX: "auto", whiteSpace: "nowrap" } }, children),
  }],
  ["next/link", { __esModule: true, default: ({ children, ...props }: React.ComponentProps<"a">) => h("a", props, children) }],
  ["./_user-actions", { UserActions: () => null }],
  ["../_ui", {
    PageTitle: ({ title }: { title: string }) => h("h1", null, title),
    KpiTrendCard: () => h("div", null, "KPI"),
    TierChip: () => h("span", { className: "adm-pill neutral" }, "Pro+"),
    compactNumber: (value: number) => String(value),
  }],
]);

async function main() {
  const pageFile = resolve("src/app/(app)/admin/users/page.tsx");
  const source = ts.transpileModule(readFileSync(pageFile, "utf8"), {
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports: { default?: (props: { searchParams: Promise<{ plan: string; sel?: string }> }) => Promise<React.ReactElement> } = {};
  const requirePage = createRequire(pageFile);
  runInNewContext(source, {
    exports, URL, URLSearchParams, Date,
    require: (id: string) => mocks.has(id) ? mocks.get(id) : id.endsWith(".css") ? {} : requirePage(id),
  }, { filename: pageFile });
  const html = renderToStaticMarkup(await exports.default!({ searchParams: Promise.resolve({ plan: "paying" }) }));
  const selectedHtml = renderToStaticMarkup(await exports.default!({ searchParams: Promise.resolve({ plan: "paying", sel: "fixture-6" }) }));
  const baseCss = readFileSync("src/app/(app)/admin/layout.tsx", "utf8").match(/<style>\{\x60([\s\S]*?)\x60\}<\/style>/)?.[1];
  assert.ok(baseCss, "Load real admin layout CSS");
  const usersCss = readFileSync("src/app/(app)/admin/users/users-layout.css", "utf8");

  const pkg = (await import("@sparticuz/chromium")).default;
  pkg.setGraphicsMode = false;
  const browser = await chromium.launch({ executablePath: await pkg.executablePath(), args: pkg.args, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    await page.route("**/*", route => route.abort());
    const render = (markup: string) => page.setContent(`<!doctype html><meta charset="utf-8"><style>
      * { box-sizing: border-box; } body { margin: 0; font: 14px sans-serif; }
      :root { --bg-elev: #fff; --border-ds: #ddd; --primary: 145 50% 25%; }
      @media (min-width: 1024px) { .fixture-shell { margin-inline-start: 220px; } }
      ${baseCss}${usersCss}
    </style><main class="fixture-shell"><div class="adm-root"><div class="adm-content">${markup}</div></div></main>`);
    await render(html);

    const gridLayout = () => page.evaluate(() => {
      const area = document.querySelector<HTMLElement>(".adm-users-table-scroll")!;
      const list = document.querySelector(".adm-users-list-card")!.getBoundingClientRect();
      const details = document.querySelector(".adm-users-details")!.getBoundingClientRect();
      const head = document.querySelector(".adm-users-table-head")!;
      const row = document.querySelector(".adm-users-row")!;
      return {
        aligned: Math.abs(head.children[8].getBoundingClientRect().left - row.children[8].getBoundingClientRect().left) < 1,
        sourceFits: head.children[8].getBoundingClientRect().right <= area.getBoundingClientRect().right + 1,
        onSide: details.left >= list.right + 10 && Math.abs(details.top - list.top) < 1,
        stacked: details.top >= list.bottom + 10,
        scrollX: area.scrollWidth - area.clientWidth,
        bodyFits: document.documentElement.scrollWidth <= window.innerWidth,
      };
    });

    assert.equal(await page.locator(".adm-users-row").count(), users.length);
    assert.equal(await page.locator(".adm-users-row").first().getAttribute("href"), "/admin/users?plan=paying&sel=fixture-0");
    assert.deepEqual(await gridLayout(), {
      aligned: true, sourceFits: true, onSide: true, stacked: false, scrollX: 0, bodyFits: true,
    });

    // A wide viewport with side navigation still may not fit both cards.
    await page.setViewportSize({ width: 1280, height: 900 });
    assert.deepEqual(await gridLayout(), {
      aligned: true, sourceFits: true, onSide: false, stacked: true, scrollX: 0, bodyFits: true,
    });

    await page.setViewportSize({ width: 780, height: 900 });
    const tablet = await gridLayout();
    assert.ok(tablet.stacked && tablet.aligned && tablet.bodyFits && tablet.scrollX > 0);
    await page.getByRole("region", { name: "Elenco utenti" }).evaluate(el => { el.scrollLeft = el.scrollWidth; });
    const scrolled = await gridLayout();
    assert.ok(scrolled.sourceFits && scrolled.aligned);
    await page.getByRole("region", { name: "Elenco utenti" }).evaluate(el => { el.scrollTop = 100; });
    const sticky = await page.locator(".adm-users-table-head").evaluate(el =>
      Math.abs(el.getBoundingClientRect().top - el.closest(".adm-users-table-scroll")!.getBoundingClientRect().top) < 1);
    assert.ok(sticky, "Header remains visible when scrolling the list");

    await page.setViewportSize({ width: 390, height: 844 });
    const mobile = await gridLayout();
    assert.ok(mobile.stacked && mobile.bodyFits && mobile.scrollX === 0);
    assert.equal(await page.locator(".adm-users-table-head").isVisible(), false);
    assert.ok(await page.locator(".adm-users-row").first().getByText("Verificata").isVisible());
    await page.setViewportSize({ width: 1366, height: 768 });
    await render(selectedHtml);
    assert.ok(await page.locator(".adm-users-details").getByText(users[6].email, { exact: true }).count());
    assert.ok(await page.locator(".adm-users-details").evaluate(el=>el.getBoundingClientRect().top < el.parentElement!.querySelector(".adm-users-list-card")!.getBoundingClientRect().top));
    assert.equal(await page.locator(".adm-users-row").count(), users.length, "Opening details leaves all rows and controls available");
    console.log("PASS admin users layout: aligned header, contained overflow, wide rail and narrow mobile/tablet layout on synthetic data");
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
