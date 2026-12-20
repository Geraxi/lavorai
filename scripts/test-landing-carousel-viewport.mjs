import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
      import {ShowcaseCarousel} from "./src/components/landing/showcase-section";
      import styles from "./src/components/landing/landing-homepage.module.css";
      const jobs = [
        {title:"Product Manager", company:"Studio North", location:"Milano", type:"Full time", tags:["Product","Growth","Tech"], mark:"N"},
        {title:"UX Designer", company:"Forma Studio", location:"Roma", type:"Hybrid", tags:["Design","Research","UX"], mark:"F"},
        {title:"Data Analyst", company:"Orbit Labs", location:"Remote", type:"Full time", tags:["Data","Insights","Tech"], mark:"O"}
      ];
      window.renderShowcase = (en = false) => root.render(<main className={styles.home}><div className={styles.container}><div className={styles.cvShowcase}>
        <ShowcaseCarousel l={(it, english) => en ? english : it} jobs={jobs} />
      </div></div></main>);
      const root = createRoot(document.getElementById("root"));
      window.renderShowcase();`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  jsx: "automatic",
  outdir: resolve("/tmp/lavorai-carousel-test-build"),
  write: false,
  loader: { ".module.css": "local-css" },
  external: ["/lavorai-*.jpg"],
  define: { "process.env.NODE_ENV": '"production"' },
});

const globals = cssHelpers.compileGlobalsCss("/tmp/lavorai-carousel-fixture-css");
const art = readFileSync("public/lavorai-starlit-sky.jpg").toString("base64");
const css = result.outputFiles.find(f => f.path.endsWith(".css")).text
  .replaceAll("/lavorai-starlit-sky.jpg", `data:image/jpeg;base64,${art}`);
chromiumPackage.setGraphicsMode = false;
const browser = await chromium.launch({ executablePath: await chromiumPackage.executablePath(), args: chromiumPackage.args, headless: true });
try {
  const page = await browser.newPage({ viewport:{width:1440,height:900}, reducedMotion:"reduce" });
  await page.route("**/*", r => r.abort());
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>${globals}${css}</style><div id="root"></div>`);
  await page.addScriptTag({ content: result.outputFiles.find(f => f.path.endsWith(".js")).text });
  const region = page.getByRole("region", { name:"Anteprima illustrativa" });
  const checkFit = async (width, count) => {
    await page.waitForFunction(count => document.querySelectorAll('[data-fan-visible="true"]').length === count, count);
    const positions = await page.getByRole("region").evaluate(el => {
      const stage = el.parentElement.getBoundingClientRect();
      const visible = [...el.querySelectorAll('[data-fan-visible="true"]')].map(node => node.getBoundingClientRect());
      const slide = el.querySelector('[aria-hidden="false"]');
      const sheet = slide.querySelector("article");
      const frame = sheet.parentElement;
      return {
        all: visible.every(r => r.left >= stage.left - 1 && r.right <= stage.right + 1),
        paperFits: frame.getBoundingClientRect().bottom >= sheet.getBoundingClientRect().bottom - 1,
        viewport: document.documentElement.scrollWidth,
      };
    });
    assert.equal(positions.all,true,`${width}px: every visible slide fits without clipping`);
    assert.equal(positions.paperFits,true,`${width}px: full sample document fits vertically`);
    assert.equal(positions.viewport,width,`${width}px: no document-level horizontal scroll`);
  };
  await region.waitFor();
  for (const [width,count] of [[1440,5],[1024,5],[820,5],[768,3],[640,3],[390,1],[320,1]]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await checkFit(width,count);
  }
  await region.focus();
  await region.press("End");
  assert.match(await region.locator('[aria-hidden="false"]').first().getAttribute("aria-label"), /6 di 6/);
  await region.press("Home");
  await checkFit(320,1);
  await page.evaluate(() => window.renderShowcase(true));
  await page.getByRole("button",{name:/Show: Sample CV/}).click();
  await page.setViewportSize({width:1440,height:900});
  await page.getByText("EDUCATION",{exact:true}).waitFor();
  await checkFit(1440,5);
  await page.getByRole("region").hover();
  await page.waitForTimeout(150);
  await checkFit(1440,5);
  await page.evaluate(() => window.renderShowcase(false));
  if (process.env.LANDING_CAROUSEL_SCREENSHOT) {
    await page.getByRole("region").blur();
    await page.screenshot({path:process.env.LANDING_CAROUSEL_SCREENSHOT});
  }
  console.log("PASS landing carousel: full slides and CV/cover letter at 320–1440 px, arrow navigation and hover.");
} finally {
  await browser.close();
}
