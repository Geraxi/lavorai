import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { chromium } from "playwright";
import chromiumPackage from "@sparticuz/chromium";
import {compileGlobalsCss} from "./lib/compile-fixture-css.ts";

const landing = readFileSync("src/components/landing/landing-homepage.tsx", "utf8");
assert.match(landing, /<RoleLanyardShowcase l=\{l\}/);
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("tsx/package.json"))("esbuild");
const result = await build({
  stdin: {
    contents: `import React from "react";
      import {createRoot} from "react-dom/client";
      import {RoleLanyardShowcase} from "./src/components/landing/role-lanyard-showcase";
      import styles from "./src/components/landing/landing-homepage.module.css";
      const root=createRoot(document.getElementById("root"));
      window.renderPreview=(en=false)=>root.render(<div className={styles.home}><main><section className={styles.tailoring}>
       <div className={styles.container}><div className={styles.centerHeading}><h2>{en?"A tailored CV.":"Un CV su misura."}<br/>{en?"For every role.":"Per ogni ruolo."}</h2></div>
       <div className={styles.cvShowcase}><RoleLanyardShowcase l={(it,english)=>en?english:it}/></div>
       <p className={styles.visualNote}>{en?"Illustrative example. Fictional profile and roles.":"Esempio illustrativo. Profilo e posizioni fittizi."}</p></div></section></main></div>);
      window.renderPreview();`,
    resolveDir: process.cwd(), loader: "tsx",
  },
  bundle: true, jsx: "automatic", outdir: "/tmp/lavorai-role-rail-test-build", write: false,
  loader: { ".module.css": "local-css" }, external: ["/lavorai-*.jpg"],
  define: { "process.env.NODE_ENV": '"production"' },
});
const art=readFileSync("public/lavorai-starlit-sky.jpg").toString("base64");
const displayFont=readFileSync("src/components/landing/fonts/InstrumentSerif-Regular.ttf").toString("base64");
const css=result.outputFiles.find(f=>f.path.endsWith(".css")).text.replaceAll("/lavorai-starlit-sky.jpg",`data:image/jpeg;base64,${art}`)
  + `@font-face{font-family:FixtureSerif;src:url(data:font/ttf;base64,${displayFont}) format('truetype');} :root{--font-inter:Arial;--font-landing-display:FixtureSerif;}`;
const js=result.outputFiles.find(f=>f.path.endsWith(".js")).text;
const globals=compileGlobalsCss("/tmp/lavorai-role-rail-fixture-css");
const out=process.env.ROLE_RAIL_SCREENSHOTS;
if(out) mkdirSync(out,{recursive:true});
chromiumPackage.setGraphicsMode=false;
const browser=await chromium.launch({executablePath:await chromiumPackage.executablePath(),args:chromiumPackage.args,headless:true});

try {
  const page=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:"reduce"});
  const errors=[];const network=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",route=>{network.push(route.request().url());return route.abort()});
  await page.setContent(`<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${globals}${css}</style><div id="root"></div></html>`);
  await page.addScriptTag({content:js});
  const group=page.getByRole("group",{name:"Ruoli di esempio"});
  const cv=page.getByRole("article",{name:"Giulia Rossi"});
  await group.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const evidence=()=>cv.locator("[data-evidence]").evaluateAll(n=>n.map(el=>el.dataset.evidence));
  assert.deepEqual(await evidence(),["product","research","systems"]);
  for(const [role,id] of [["UX Researcher","research"],["Design Systems Designer","systems"],["Product Designer","product"]]){
    const badge=group.getByRole("button",{name:role,exact:true});
    await badge.focus();await page.keyboard.press("Enter");
    await cv.getByText(role,{exact:true}).waitFor();
    assert.equal(await badge.getAttribute("aria-pressed"),"true");
    assert.equal(await badge.getAttribute("data-face"),"back");
    assert.equal((await evidence())[0],id);
    assert.deepEqual((await evidence()).sort(),["product","research","systems"]);
    await page.keyboard.press("Escape");assert.equal(await badge.getAttribute("data-face"),"front");
  }
  for(const width of [1440,1024,760,390,320]){
    await page.setViewportSize({width,height:960});
    const fit=await cv.evaluate(el=>({width:document.documentElement.scrollWidth,
      unclipped:el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1,
      lastVisible:el.lastElementChild.getBoundingClientRect().bottom<=el.getBoundingClientRect().bottom,
    }));
    assert.deepEqual(fit,{width,unclipped:true,lastVisible:true});
    assert.equal(await group.getByRole("button").count(),3);
  }
  await page.setViewportSize({width:1440,height:960});
  await group.getByRole("button",{name:"UX Researcher",exact:true}).click();
  if(out) await page.screenshot({path:resolve(out,"Ruoli-CV-desktop.png"),fullPage:true});
  await page.setViewportSize({width:390,height:900});
  if(out) await page.screenshot({path:resolve(out,"Ruoli-CV-mobile.png"),fullPage:true});
  await page.evaluate(()=>window.renderPreview(true));
  await page.getByRole("group",{name:"Example roles"}).waitFor();
  await cv.getByText("Education",{exact:true}).waitFor();
  const motion=await page.getByRole("button",{name:"UX Researcher",exact:true}).evaluate(el=>getComputedStyle(el.lastElementChild).transitionDuration);
  assert.equal(motion,"0s");
  assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
  console.log("PASS landing role rail: three roles, same experience, keyboard flips, five widths, bilingual copy, no external requests.");
} finally { await browser.close(); }
