import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { build as buildEsbuild } from "esbuild";
import { chromium } from "playwright";

import { EMPTY_PROFILE } from "../src/lib/cv-profile-types";
import { STAGE_ORDER } from "../src/components/ui-premium/tone";

const now=new Date();
const iso=(delta:number)=>new Date(+now+delta*86400_000).toISOString().slice(0,10);
const h=React.createElement;
const { build } = createRequire(require.resolve("tsx/package.json"))("esbuild") as { build: typeof buildEsbuild };
const profile={
  ...EMPTY_PROFILE,firstName:"Sofia",lastName:"Marini",title:"Product Designer",city:"Milano",email:"sofia@example.invalid",
  summary:"Progetto prodotti digitali facendo ricerca con gli utenti e collaborando con team di prodotto e sviluppo.",
  experiences:Array.from({length:5},(_,i)=>({
    role:i===0?"Senior Product Designer":"Product Designer",company:["Studio Lume","Forma","Nuovo Spazio","Atlantide","Nodo"][i],
    location:"Milano",startDate:String(2025-i),endDate:i?String(2026-i):"",
    description:"Progettazione di flussi e interfacce accessibili, ricerca e verifica con gli utenti.",
    bullets:["Analisi dei bisogni e prototipazione.","Collaborazione con un team multidisciplinare."],
  })),
  education:[{degree:"Design della Comunicazione",school:"Politecnico di Milano",location:"Milano",startDate:"2015",endDate:"2018",notes:""}],
  skills:["Figma","UX research","Prototipazione","Design systems"].map(name=>({name})),
  languages:[{name:"Italiano",level:"C2"},{name:"Inglese",level:"B2"}],
  links:[{label:"Portfolio completo",url:"https://example.invalid/portfolio"}],
};
const company=["Atelier","Linea Studio","Campus","Scale","Orizzonte","Forma"];
const records=company.map((name,i)=>({id:`synthetic-${i}`,createdAt:new Date(+now-i*86400_000),
  lastReplyAt:new Date(+now-i*3600_000),stage:STAGE_ORDER[i+7],job:{title:i===1?"Senior Product Designer, Design Systems":"Product Designer",company:name}}));
const weeks=Array.from({length:8},(_,i)=>({start:iso(-56+i*7),end:iso(-50+i*7),sent:[0,4,2,5,4,8,7,10][i],replies:[0,1,1,2,1,3,3,4][i]}));
const daily=(tail:number[])=>[...Array<number>(30-tail.length).fill(0),...tail];
const fixtures=new Map<string,unknown>([
  ["@/lib/session",{getCurrentUser:async()=>({id:"synthetic",name:"Sofia Marini",emailVerified:now,subscriptionStatus:"active"})}],
  ["next-intl/server",{getLocale:async()=>"it"}],
  ["next-intl",{useLocale:()=>"it",useTranslations:()=> (key:string)=>(({sectionWork:"Lavoro",sectionProfile:"Profilo",logout:"Esci"} as Record<string,string>)[key]??key)}],
  ["next/navigation",{usePathname:()=>"/dashboard"}],
  ["next-auth/react",{signOut:()=>{throw new Error("No auth in fixture");}}],
  ["swr",{__esModule:true,default:()=>({})}],
  ["@/components/auto-apply-toggle",{AutoApplyToggle:()=>h("span",null,"Auto-apply")}],
  ["@/components/ui/shader-aurora-veil",{ShaderAuroraVeil:()=>null}],
  ["@/lib/attention-repository",{getAttentionQueue:async()=>({items:[
    {id:"review",title:"Approva la bozza per Studio Lume",detail:"Controlla CV e lettera prima di autorizzare l’invio.",href:"/applications/synthetic-review",unread:true},
    {id:"questions",title:"Profilo richiesto da Forma",detail:"L’azienda chiede una risposta sul preavviso.",href:"/questions",unread:true},
    {id:"reply",title:"Hai una risposta da Linea Studio",detail:"Il recruiter chiede gli orari per un primo incontro.",href:"/inbox",unread:true},
    {id:"check",title:"Verifica una candidatura",detail:"La ricevuta non è disponibile.",href:"/applications/synthetic-check"},
    {id:"draft",title:"Materiali pronti per Campus",detail:"Apri la bozza per controllare i documenti.",href:"/materiali"},
  ]})}],
  ["@/lib/onboarding",{getOnboardingState:async()=>({hasVerifiedEmail:true,hasUploadedCv:true,hasSetPreferences:true})}],
  ["@/lib/db",{prisma:{cVProfile:{findUnique:async()=>profile},cVDocument:{findFirst:async()=>({originalFilename:"Sofia_Marini_CV.pdf",createdAt:now})},
    application:{findMany:async({take}:{take:number})=>records.slice(0,take)}}}],
  ["@/lib/cv-profile-types",{rowToProfile:()=>profile}],
  ["@/lib/dashboard-metrics-shared",{
    applicationStage:(r:(typeof records)[number])=>r.stage,
    getApplicationStageCounts:async()=>({total:135,stages:Object.fromEntries(STAGE_ORDER.map((stage,i)=>[stage,stage==="sent"?42:stage==="sent_unverified"?13:i===0?2:i+3]))}),
    getRecruiterReplies:async()=>9,getInterviewInvites:async()=>3,getOffers:async()=>1,getMatchingOpportunityCount:async()=>24,
    getDashboardTimeSeries:async()=>({
      daily:{confirmed:daily([1,0,0,2,0,1,0,0,0,3,0,1,0,0,0,2,0,0,0,1,0,1,0,2,0,2]),replies:daily([0,1,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,0,2,0,1,0,0,1,1]),interviews:daily([0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,1])},
      weeks,
    }),
  }],
  ["@/components/new-search-button",{NewSearchButton:()=>h("a",{href:"/discover",className:"pm-btn-primary"},"Nuova ricerca")}],
  ["@/components/welcome-modal",{WelcomeModal:()=>null}],
  ["@/components/dashboard-live-refresh",{DashboardLiveRefresh:()=>null}],
  ["@/components/post-login-checkout",{PostLoginCheckout:()=>null}],
  ["next/link",{__esModule:true,default:({children,...props}:React.ComponentProps<"a">)=>h("a",props,children)}],
]);
const cache=new Map<string,any>();
function moduleAt(input:string):any {
  const full=([".tsx",".ts"].map(ext=>input+ext).find(path=>{try {readFileSync(path);return true;}catch{return false;}}))??input;
  if(cache.has(full))return cache.get(full);
  const exportsObj={};
  cache.set(full,exportsObj);
  const code=ts.transpileModule(readFileSync(full,"utf8"),{compilerOptions:{esModuleInterop:true,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const local=createRequire(full);
  runInNewContext(code,{exports:exportsObj,Date,console,process,require:(id:string)=>{
    if(fixtures.has(id))return fixtures.get(id);
    if(id.endsWith(".css"))return {};
    if(id.startsWith("@/"))return moduleAt(resolve("src",id.slice(2)));
    if(id.startsWith("."))return moduleAt(resolve(dirname(full),id));
    return local(id);
  }},{filename:full});
  return exportsObj;
}
const cssFiles=["src/app/globals.css","src/components/design/user-workspace.css","src/components/design/product-workspace.css","src/components/ui-premium/premium.css","src/components/ui-premium/shell.css","src/components/ui-premium/legacy.css","src/app/(app)/dashboard/dashboard.css"];
const fixtureCss=`
*{box-sizing:border-box} a{color:inherit;text-decoration:inherit} body{margin:0;font:14px/1.4 system-ui,sans-serif}
[data-fixture-label] { position: fixed; inset: auto auto 6px 12px; z-index: 90; padding: 2px 6px; border-radius: 4px; background: var(--bg); color: var(--fg-muted); font: 9px system-ui; pointer-events: none; }
`;
async function main(){
  fixtures.set("@/components/dashboard-cv-preview",{DashboardCvPreview:()=>h("div",{id:"cv-preview-root"})});
  const {default:dashboard}=moduleAt(resolve("src/app/(app)/dashboard/page.tsx"));
  const {AppShell}=moduleAt(resolve("src/components/design/app-shell.tsx"));
  const rendered=renderToStaticMarkup(h(AppShell,{sidebarProps:{userName:"Sofia Marini",userPlan:"Pro",applicationsCount:42}},await dashboard()));
  const client=await build({stdin:{contents:`import React from "react";import {createRoot,hydrateRoot} from "react-dom/client";
import {DashboardActivityChart} from "./src/components/dashboard-activity-chart";
hydrateRoot(document.querySelector(".dash-trend .pm-pad"),<DashboardActivityChart weeks={${JSON.stringify(weeks)}} locale="it" />);
import {DashboardCvPreview} from "./src/components/dashboard-cv-preview";
import {DashboardCvPaper} from "./src/components/dashboard-cv-paper";
createRoot(document.getElementById("cv-preview-root")).render(<DashboardCvPreview lang="it" summary={<span className="dash-cv-identity"><strong>Sofia Marini</strong></span>}><DashboardCvPaper profile={${JSON.stringify(profile)}} name="Sofia Marini" lang="it" /></DashboardCvPreview>);`,
    resolveDir:process.cwd(),loader:"tsx"},bundle:true,jsx:"automatic",write:false,define:{"process.env.NODE_ENV":'"production"'}});
  const pkg=(await import("@sparticuz/chromium")).default; pkg.setGraphicsMode=false;
  const browser=await chromium.launch({executablePath:await pkg.executablePath(),args:pkg.args,headless:true});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,hasTouch:true,reducedMotion:"reduce"});
    await page.route("**/*",route=>route.abort());
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>${cssFiles.map(path=>readFileSync(path,"utf8")).join("\n")}${fixtureCss}</style>
<body>${rendered}<span data-fixture-label>DATI DI ESEMPIO</span></body>`);
    await page.addScriptTag({content:client.outputFiles![0].text});
    await page.getByRole("button",{name:"Anteprima CV"}).waitFor();
    assert.equal(await page.locator(".dash [data-kpi]").count(),5);
    assert.equal(await page.locator(".dash-stat-spark").count(),3,"No synthetic sparklines for totals without history");
    const weekly=page.getByRole("button",{name:/Invii confermati: 10 · Risposte: 4/});
    assert.equal(await page.locator(".dash-chart-week").count(),8);
    await weekly.hover();
    await page.locator(".dash-chart-key b").first().waitFor();
    assert.deepEqual(await page.locator(".dash-chart-key b").allTextContents(),["10","4"]);
    await page.locator(".workspace-topbar").hover();
    await weekly.focus();
    await weekly.press("Enter");
    assert.equal(await weekly.getAttribute("aria-pressed"),"true");
    await weekly.press("Escape");
    assert.equal(await weekly.getAttribute("aria-pressed"),"false");
    assert.equal(await page.locator(".dash-chart-key b").count(),0);
    await weekly.blur();
    assert.equal(await page.locator(".dash-activity .pm-row").count(),3,"Home shows just three most recent items");
    assert.equal(await page.locator(".dash-progress, .dash-todo, .dash-interviews").count(),0,"No duplicate overview panels");
    assert.equal(await page.locator(".dash-activity .pm-link").getAttribute("href"),"/applications");
    assert.equal(await page.locator(".dash-trend .pm-link").getAttribute("href"),"/analytics");
    assert.equal(await page.locator(".dash details, .dash [hidden]").count(),0);
    const preview=page.getByRole("button",{name:"Anteprima CV"});
    const modal=page.getByRole("dialog",{name:"Anteprima CV"});
    const close=modal.getByRole("button",{name:"Chiudi anteprima"});
    assert.equal(await modal.isVisible(),false,"No full CV on the dashboard before opening");
    assert.ok(await page.locator(".dash-cv-panel").evaluate(el=>el.getBoundingClientRect().height<240),"Dashboard CV is a compact summary");
    await preview.focus();
    await preview.press("Enter");
    await modal.waitFor();
    assert.equal(await close.evaluate(el=>el===document.activeElement),true);
    assert.ok(await modal.locator(".dash-cv-paper").evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=14),"No scale-to-fit text");
    assert.ok(await modal.getByText("Portfolio completo",{exact:false}).count(),"Last section remains present");
    await close.press("Escape");
    assert.equal(await modal.isVisible(),false,"Escape closes the preview");
    assert.ok(await preview.evaluate(el=>el===document.activeElement),"Focus returns to the preview button");
    const desktopRows=()=>page.locator("[data-kpi]").evaluateAll(cards=>new Set(cards.map(n=>Math.round(n.getBoundingClientRect().top))).size);
    assert.equal(await desktopRows(),1,"Desktop KPIs share one row");
    assert.equal(await page.locator(".dash-stat-hint").count(),5,"Each KPI explains what it counts");
    assert.equal(await page.locator(".dash-stat-total").count(),5);
    assert.deepEqual(await page.locator(".dash-stat-period").allTextContents(),["16 eventi · 30 gg","8 eventi · 30 gg","3 eventi · 30 gg"]);
    assert.equal(await page.locator('.pm-sidebar a[aria-current="page"]').getAttribute("href"),"/dashboard");
    const surfaces=()=>page.locator(".dash-stat, .dash-panel, .dash-hero-main, .dash-hero-jobs").evaluateAll(nodes=>new Set(nodes.map(el=>{
      const css=getComputedStyle(el);
      return [css.backgroundColor,css.backgroundImage,css.borderTopColor,css.borderTopLeftRadius].join("|");
    })).size);
    assert.equal(await surfaces(),1,"Cards share one workspace surface, border and radius in dark mode");
    const opportunitiesTile=page.locator("a.dash-hero-jobs");
    assert.equal(await opportunitiesTile.getAttribute("href"),"/discover");
    assert.match(await opportunitiesTile.innerText(),/24/);
    assert.match(await opportunitiesTile.innerText(),/Offerte compatibili/i);
    const placement=await page.locator(".dash-hero-jobs, .dash-cv-panel").evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().right));
    assert.ok(Math.abs(placement[0]-placement[1])<2,"Opportunity tile aligns with CV column edge");
    assert.equal(await page.locator(".dash-activity .pm-row").count(),3);
    assert.ok(await page.locator(".dash-feed .pm-activity, .dash-feed .pm-empty").count(),"Activity feed surface is present");
    const viewportBottom=await page.locator(".dash-grid").evaluate(el=>el.getBoundingClientRect().bottom);
    if(process.env.DASHBOARD_FIXTURE_SCREENSHOT){await preview.blur();await page.screenshot({path:process.env.DASHBOARD_FIXTURE_SCREENSHOT,fullPage:true});}
    if(viewportBottom>900) console.log(await page.locator(".dash-kpis, .dash-hero, .dash-column, .dash-grid section").evaluateAll(nodes=>nodes.map(node=>({class:node.className,width:node.getBoundingClientRect().width,top:node.getBoundingClientRect().top,height:node.getBoundingClientRect().height}))));
    assert.ok(viewportBottom<=900,`Main dashboard blocks exceed 1440×900 fixture: ${viewportBottom}`);
    const painted=()=>page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    await page.setViewportSize({width:1280,height:800});
    await painted();
    assert.equal(await desktopRows(),1,"Laptop KPIs share one row");
    assert.ok(await page.locator(".dash-grid").evaluate(el=>el.getBoundingClientRect().bottom<=800),"Laptop overview also fits");
    await page.locator(".workspace-topbar").hover();
    await page.evaluate(()=>document.documentElement.dataset.theme="light");
    await painted();
    assert.equal(await desktopRows(),1);
    assert.equal(await surfaces(),1,"Cards share the same visual treatment in light mode");
    assert.ok(await page.locator(".dash-grid").evaluate(el=>el.getBoundingClientRect().bottom<=800),"Laptop overview also fits in light mode");
    await page.evaluate(()=>delete document.documentElement.dataset.theme);
    await page.setViewportSize({width:390,height:844});
    await painted();
    await weekly.tap();
    assert.equal(await weekly.getAttribute("aria-pressed"),"true");
    await preview.getByText("Sofia Marini",{exact:true}).tap();
    await modal.waitFor();
    assert.ok(await modal.evaluate(el=>{
      const b=el.getBoundingClientRect();return b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight;
    }),"Modal fits a phone screen");
    const content=modal.getByRole("region",{name:"Contenuto del CV"});
    assert.ok(await content.evaluate(el=>el.scrollHeight>el.clientHeight&&el.scrollWidth===el.clientWidth),"Only the document body scrolls");
    await content.getByText("Portfolio completo",{exact:false}).scrollIntoViewIfNeeded();
    assert.ok(await content.evaluate(el=>el.scrollTop>0),"Can scroll to the last section");
    assert.ok(await close.isVisible(),"Close stays visible after scrolling");
    await close.tap();
    assert.equal(await modal.isVisible(),false);
    await preview.tap();
    assert.equal(await content.evaluate(el=>el.scrollTop),0,"Reopening begins at the top");
    if(process.env.DASHBOARD_CV_FIXTURE_SCREENSHOT)await page.screenshot({path:process.env.DASHBOARD_CV_FIXTURE_SCREENSHOT});
    await close.tap();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390,"Mobile has no horizontal scrolling");
    assert.ok(await page.locator(".lavorai-main").evaluate(el=>el.scrollWidth===el.clientWidth),"The actual app scroll container does not overflow sideways");
    assert.ok(await page.locator(".lavorai-mobile-bottom-nav").isVisible(),"Real mobile navigation is still rendered");
    const mobilePlacement=await page.locator(".dash-hero-main, .dash-hero-jobs").evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().top));
    assert.ok(mobilePlacement[1]>mobilePlacement[0],"Opportunity tile follows the next action on mobile");
    assert.equal(await page.getByRole("link",{name:"Gestisci CV",exact:true}).getAttribute("href"),"/cv");
    console.log("PASS dashboard browser fixture: no duplicate panels, three recent items, one-screen desktop and laptop, readable CV modal, focus return and no mobile overflow");
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
