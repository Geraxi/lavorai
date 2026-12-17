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
       <div className={styles.container}><div className={styles.cvShowcase}><RoleLanyardShowcase l={(it,english)=>en?english:it}/></div>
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
  const rail=page.locator('[data-slot="team-lanyard-rail"]');
  const stage=rail.locator('[data-stage]');
  const document=page.locator('#landing-tailored-cv');
  await rail.waitFor();
  await page.evaluate(()=>window.document.fonts.ready);
  await page.waitForFunction(()=>[...window.document.querySelectorAll('[data-face="front"] img')].length===8 && [...window.document.querySelectorAll('[data-face="front"] img')].every(img=>img.complete&&img.naturalWidth>0));
  assert.equal(await rail.locator('[data-rail]').count(),1);
  assert.equal(await rail.locator('[data-strap]').count(),8);
  assert.equal(await rail.locator('[data-face="back"]').count(),8);
  const badge=rail.getByRole('button',{name:'Giulia Rossi, Product Designer',exact:true});
  await badge.focus();await page.keyboard.press('Enter');
  assert.equal(await badge.getAttribute('aria-pressed'),'true');
  await rail.getByRole('link',{name:'Vedi CV'}).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await badge.getAttribute('aria-pressed'),'false');
  await badge.press('ArrowRight');
  await document.getByText('Frontend Engineer',{exact:true}).waitFor();
  const next=rail.getByRole('button',{name:'Luca Conti, Frontend Engineer',exact:true});
  await next.press('Enter');
  assert.equal(await next.getAttribute('data-flipped'),'true');
  assert.match(await document.innerText(),/TypeScript/);
  if(out) await page.screenshot({path:resolve(out,'Lanyard-originale-desktop.png'),fullPage:true});
  const target=await next.boundingBox();
  assert.ok(target);
  await page.mouse.move(target.x+target.width/2,target.y+target.height/2);
  await page.mouse.down();
  await page.mouse.move(target.x+target.width/2,target.y+target.height/2+42,{steps:4});
  await page.waitForFunction(()=>parseFloat(window.document.querySelector('[data-lanyard="1"] [data-strap]').style.getPropertyValue('--stretch'))>10);
  await page.mouse.up();
  for(const width of [1440,1024,760,390,320]){
    await page.setViewportSize({width,height:960});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const fit=await document.evaluate(el=>({width:window.document.documentElement.scrollWidth,
      unclipped:el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1,
    }));
    assert.deepEqual(fit,{width,unclipped:true});
    assert.equal(await stage.locator('[data-badge]').count(),8);
  }
  await page.setViewportSize({width:390,height:900});
  await page.waitForFunction(()=>window.document.querySelector('[data-slot="team-lanyard-rail"]').dataset.mode==='carousel');
  await rail.getByRole('button',{name:'Mostra Sara Neri',exact:true}).click();
  await document.getByText('Data Analyst',{exact:true}).waitFor();
  if(out) await page.screenshot({path:resolve(out,'Lanyard-originale-mobile.png'),fullPage:true});
  await page.evaluate(()=>window.renderPreview(true));
  await rail.getByRole('heading',{name:'Flip a badge. See the CV for that role.'}).waitFor();
  await document.getByText('Highlighted experience',{exact:true}).waitFor();
  assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
  console.log("PASS original lanyard rail: eight local portraits, original keyboard flip, CV updates, five widths, mobile dots, bilingual copy, no external traffic.");
} finally { await browser.close(); }
