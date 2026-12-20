import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import chromiumPackage from "@sparticuz/chromium";
import cssHelpers from "./lib/compile-fixture-css.ts";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("tsx/package.json"))("esbuild");
const result = await build({
  stdin: {
    contents: `import React from "react";
      import {createRoot} from "react-dom/client";
      import {AdminReportsView} from "./src/components/admin-reports-view";
      const root = createRoot(document.getElementById("root"));
      root.render(<div className="adm-content"><AdminReportsView locale="it" /></div>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true, jsx: "automatic", outdir: resolve("/tmp/lavorai-report-test-build"),
  write: false, define: { "process.env.NODE_ENV": '"production"' },
});
const css = cssHelpers.compileGlobalsCss("/tmp/lavorai-report-fixture-css") + result.outputFiles.find(f => f.path.endsWith(".css")).text;
const titles = ["Anteprima del curriculum", "Salvataggio delle preferenze", "Migliorare i filtri di ricerca", "Validazione documento PDF", "Suggerimento per le candidature", "Accesso dalla pagina iniziale", "Conferma della ricezione", "Anteprima dei materiali"];
const data = titles.map((subject, i) => ({
  id: String(i + 1), category: i % 2 ? "bug" : "feedback", status: ["new", "in_review", "resolved", "closed"][i % 4],
  subject, createdAt: "2026-12-16T10:00:00Z", updatedAt: "2026-12-16T10:00:00Z",
  description: "Descrizione di esempio per verificare la nuova interfaccia. Nessun dato di un utente reale.",
  pageContext: "dashboard", locale: "it", attachments: [],
  user: { name: i % 2 ? "Profilo demo" : "Account di prova", email: "demo@example.invalid" },
}));
chromiumPackage.setGraphicsMode = false;
const browser = await chromium.launch({ executablePath: await chromiumPackage.executablePath(), args: chromiumPackage.args, headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  await page.route("**/*", route => route.abort());
  let patched = 0;
  let latestListParams;
  await page.route("https://reports.test/**", async route => {
    const url = new URL(route.request().url());
    const res = body => route.fulfill({ json: body });
    if (url.pathname === "/") {
      return route.fulfill({ contentType: "text/html", body: `<!doctype html><meta charset="utf-8"><style>${css}
          html{--font-inter:system-ui,sans-serif;font-family:var(--font-inter)} body{margin:0}.adm-content{padding:16px 22px; min-height:100vh}
          @media(max-width:720px){.adm-content{padding:12px}}
        </style><div id="root"></div>` });
    }
    if (url.pathname === "/api/admin/reports") {
      latestListParams = url.searchParams;
      const rows = data.filter(r => (!url.searchParams.get("category") || r.category === url.searchParams.get("category")) && (!url.searchParams.get("status") || r.status === url.searchParams.get("status")));
      const pageNum = Number(url.searchParams.get("page"));
      return res({ reports: pageNum === 1 ? rows : [rows.at(-1)].filter(Boolean), page: pageNum, hasMore: pageNum === 1 && rows.length === 8 });
    }
    if (url.pathname.startsWith("/api/admin/reports/")) {
      const row = data.find(r => r.id === url.pathname.split("/").at(-1));
      if (route.request().method() === "PATCH") {
        patched += 1;
        row.status = route.request().postDataJSON().status;
        return res({ report: row });
      }
      return res({ report: row });
    }
    return route.abort();
  });
  await page.goto("https://reports.test/");
  await page.addScriptTag({ content: result.outputFiles.find(f => f.path.endsWith(".js")).text });
  const overflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
  const items = page.locator(".admin-report-item");
  await items.last().waitFor();
  assert.equal(await items.count(), 8);
  assert.equal(await page.getByRole("region", { name: "Dettagli segnalazione" }).count(), 0);
  const list = page.locator(".admin-report-list");
  assert.ok((await list.boundingBox()).width > 1200, "list uses the free desktop width");
  assert.ok(await page.getByText("Pagina 1").evaluate(n => n.getBoundingClientRect().bottom < innerHeight), "pager fits 768px");
  await overflow();
  const shots = process.env.ADMIN_REPORT_SCREENSHOTS;
  if (shots) { await mkdir(shots, { recursive: true }); await page.screenshot({ path: resolve(shots, "LavorAI-segnalazioni-desktop.png") }); }
  const dark = await list.evaluate(n => getComputedStyle(n).backgroundColor);
  await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  assert.notEqual(await list.evaluate(n => getComputedStyle(n).backgroundColor), dark);
  await overflow();
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await page.getByRole("button", { name: "Successiva" }).click();
  await page.getByText("Pagina 2").waitFor();
  await page.getByRole("button", { name: "Precedente" }).click();
  await page.getByText("Pagina 1").waitFor();
  await page.getByLabel("Tipo").selectOption("bug");
  await page.waitForFunction(() => document.querySelectorAll(".admin-report-item").length === 4);
  assert.equal(latestListParams.get("page"), "1");
  assert.equal(latestListParams.get("category"), "bug");
  await page.getByLabel("Tipo").selectOption("");
  await items.last().waitFor();
  const button = page.getByRole("button", {name: /Anteprima del curriculum/});
  await button.focus();
  await button.press("Enter");
  const detail = page.getByRole("region", { name: "Dettagli segnalazione" });
  await detail.getByRole("heading", { name: titles[0] }).waitFor();
  assert.ok(await detail.evaluate(n => n === document.activeElement), "keyboard focus moves to detail");
  assert.equal(await button.getAttribute("aria-pressed"), "true");
  if (shots) await page.screenshot({ path: resolve(shots, "LavorAI-segnalazioni-dettaglio.png") });
  await detail.getByLabel("Stato").selectOption("resolved");
  await detail.getByRole("button", { name: "Salva stato" }).click();
  await detail.getByText("Stato aggiornato.").waitFor();
  assert.equal(patched, 1);
  assert.equal(data[0].status, "resolved");
  await detail.getByRole("button", { name: "Torna alle segnalazioni" }).click();
  assert.equal(await detail.count(), 0);
  await page.waitForFunction(() => document.activeElement.textContent.includes("Anteprima del curriculum"));
  for (const width of [1024, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await overflow();
    await button.click();
    await detail.getByRole("heading", { name: titles[0] }).waitFor();
    await overflow();
    if (width < 1024) assert.ok((await detail.boundingBox()).y < (await list.boundingBox()).y, "mobile detail opens above list");
    await detail.getByRole("button", { name: "Torna alle segnalazioni" }).click();
  }
  if (shots) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: resolve(shots, "LavorAI-segnalazioni-mobile.png"), fullPage: true });
  }
  console.log("PASS reports: full-width list, fixed pager flow, responsive detail 320–1366 px, focus restore, filters, and synthetic PATCH");
} finally {
  await browser.close();
}
