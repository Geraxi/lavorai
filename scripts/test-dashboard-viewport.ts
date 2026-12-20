import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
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
import { buildDashboardFixtureCss } from "./lib/compile-fixture-css";

const itMessages=JSON.parse(readFileSync("messages/it.json","utf8"));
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
let fixturePath = "/dashboard";
let deliveryOnlyAnalytics = false;
const fixtures=new Map<string,unknown>([
  ["@/lib/session",{getCurrentUser:async()=>({id:"synthetic",name:"Sofia Marini",emailVerified:now,subscriptionStatus:"active"})}],
  ["next-intl/server",{getLocale:async()=>"it"}],
  ["next-intl",{useLocale:()=>"it",useTranslations:(namespace:string)=> {
    const dictionary=(itMessages as Record<string,unknown>)[namespace] as Record<string,string> | undefined;
    return (key:string)=>dictionary?.[key]??key;
  }}],
  ["next/navigation",{useRouter:()=>({push:()=>{throw new Error("Cannot navigate on server in fixture");}}), usePathname:()=>fixturePath, useSearchParams:()=>new URLSearchParams(), redirect:(to:string)=>{throw new Error(`Fixture redirect: ${to}`);},notFound:()=>{throw new Error("Fixture route denied");}}],
  ["next-auth/react",{signOut:()=>{throw new Error("No auth in fixture");}}],
  ["swr",{__esModule:true,default:()=>({})}],
  ["@/components/use-application-list",{useApplicationList:()=>({data:{
    applications:records.map(row=>({id:row.id,status:"success",portal:"greenhouse",atsScore:83,createdAt:row.createdAt.toISOString(),stage:"sent",replyCount:0,delivery:{phase:"confirmed",label:"Ricevuta ATS verificata",detail:"Esempio",tone:"good"},job:{...row.job,id:row.id,location:"Milano",source:"greenhouse"}})),
    summary:{total:135,confirmed:42,actionNeeded:7,interviews:3,stages:{sent_unverified:13}},total:135,
    pagination:{page:1,pageSize:20,total:135,pageCount:7},
  },isLoading:false,busy:false,mutate:()=>{}})}],
  ["@/components/auto-apply-toggle",{AutoApplyToggle:()=>h("span",null,"Auto-apply")}],
  ["@/components/ui/shader-aurora-veil",{ShaderAuroraVeil:()=>null}],
  ["@/lib/attention-repository",{getAttentionQueue:async()=>({items:[
    {id:"review",kind:"application",title:"Product Designer · Studio Lume",detail:"Rivedi la candidatura preparata",href:"/applications?id=synthetic-review&includeAll=1",unread:true},
    {id:"questions",kind:"application",title:"Product Designer · Forma",detail:"Completa le risposte richieste",href:"/questions",unread:true},
    {id:"reply",kind:"message",title:"Linea Studio",detail:"Nessuna tua risposta nella selezione recente · controlla il messaggio",href:"/inbox?message=reply",unread:true,date:new Date(+now-3600_000).toISOString()},
    {id:"check",kind:"application",title:"Product Designer · Campus",detail:"Controlla il problema di invio",href:"/applications?id=synthetic-check&includeAll=1"},
    {id:"draft",kind:"message",title:"Orizzonte",detail:"Bozza salvata da completare",href:"/inbox?message=draft",unread:true},
  ]})}],
  ["@/lib/onboarding",{getOnboardingState:async()=>({hasVerifiedEmail:true,hasUploadedCv:true,hasSetPreferences:true})}],
  ["@/lib/db",{prisma:{user:{findUnique:async()=>({productTourSeenAt:now})},cVProfile:{findUnique:async()=>profile},cVDocument:{findFirst:async()=>({originalFilename:"Sofia_Marini_CV.pdf",createdAt:now})},
    application:{findMany:async({take}:{take:number})=>records.slice(0,take)}}}],
  ["@/lib/cv-profile-types",{rowToProfile:()=>profile}],
  ["@/lib/dashboard-metrics-shared",{
    applicationStage:(r:(typeof records)[number])=>r.stage,
    getApplicationStageCounts:async()=>({total:135,stages:Object.fromEntries(STAGE_ORDER.map((stage,i)=>[stage,stage==="sent"?42:stage==="sent_unverified"?13:i===0?2:i+3]))}),
    getAnalyticsCohort:async()=>({
      days:30,sent:42,replied:8,interviews:3,portalConfirmed:42,emailDelivered:8,responseRate:19,match:72,tailored:64,
      providerAccepted:5,pending:1,legacyUnverified:13,deliveryProblems:0,sentNoBounce:2,outcomeUnknown:3,
      buckets:Array.from({length:30},(_,i)=>({date:new Date(iso(i-29)),sent:i%5===0?4:i%3===0?2:0,replies:i%4===0?1:0})),
      roles:[{role:"Product Designer",sent:42,match:72,replies:8}],segments:[{count:24,responses:6,rate:25},{count:18,responses:2,rate:11.1}],
      ...(deliveryOnlyAnalytics ? {
        sent:0,replied:0,interviews:0,portalConfirmed:0,emailDelivered:1,responseRate:0,match:null,tailored:null,
        providerAccepted:0,pending:0,legacyUnverified:0,deliveryProblems:0,sentNoBounce:1,outcomeUnknown:1,
        roles:[],segments:[],buckets:[],
      } : {}),
    }),
    getRecruiterReplies:async()=>9,getInterviewInvites:async()=>3,getOffers:async()=>1,getMatchingOpportunityCount:async()=>24,
    getDashboardTimeSeries:async()=>({
      daily:{confirmed:daily([1,0,0,2,0,1,0,0,0,3,0,1,0,0,0,2,0,0,0,1,0,1,0,2,0,2]),replies:daily([0,1,0,0,0,1,0,0,0,0,0,0,1,0,0,0,0,0,0,2,0,1,0,0,1,1]),interviews:daily([0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,1])},
      weeks,
    }),
  }],
  ["@/components/new-search-button",{NewSearchButton:()=>h("a",{href:"/discover",className:"ds-btn pm-topbar-btn"},h("svg",{"aria-hidden":true,width:14,height:14,viewBox:"0 0 24 24"},h("path",{d:"M12 5v14M5 12h14",fill:"none",stroke:"currentColor"})),"Nuova ricerca")}],
  ["@/components/welcome-modal",{WelcomeModal:()=>null}],
  ["@/components/product-tour",{ProductTour:({seen}:{seen:boolean})=>{assert.equal(seen,true);return null;}}],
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
  runInNewContext(code,{exports:exportsObj,Date,URL,URLSearchParams,console,process,require:(id:string)=>{
    if(fixtures.has(id))return fixtures.get(id);
    if(id.endsWith(".css"))return {};
    if(id.startsWith("@/"))return moduleAt(resolve("src",id.slice(2)));
    if(id.startsWith(".")){
      const target=resolve(dirname(full),id);
      if(fixtures.has(target+".tsx"))return fixtures.get(target+".tsx");
      return moduleAt(target);
    }
    return local(id);
  }},{filename:full});
  return exportsObj;
}
const cssFiles=["src/app/globals.css","src/components/design/user-workspace.css","src/components/design/product-workspace.css","src/components/design/cohesive-workspace.css","src/components/design/workspace-finish.css","src/components/design/company-logo.css","src/components/ui-premium/premium.css","src/components/ui-premium/shell.css","src/components/ui-premium/legacy.css","src/components/ui-premium/peak-kpi.css","src/app/(app)/dashboard/dashboard.css","src/app/(app)/applications/applications.css","src/components/application-pagination.css","src/app/(app)/analytics/analytics.css"];
const fixtureCss=`
:root { --font-inter: system-ui; }
[data-fixture-label] { position: fixed; inset: auto auto 6px 12px; z-index: 90; padding: 2px 6px; border-radius: 4px; background: var(--bg); color: var(--fg-muted); font: 9px system-ui; pointer-events: none; }
`;
async function main(){
  let cvSummaryMarkup = "";
  fixtures.set("@/components/dashboard-cv-preview",{DashboardCvPreview:({summary}:{summary:React.ReactNode})=>{cvSummaryMarkup=renderToStaticMarkup(summary);return h("div",{id:"cv-preview-root"});}});
  const activityPath = "@/components/ui-premium/activity-panel";
  const { ActivityPanel } = moduleAt(resolve("src/components/ui-premium/activity-panel"));
  let checkedActivityProps = false;
  let activityProps: React.ComponentProps<typeof ActivityPanel> | undefined;
  fixtures.set(activityPath, {
    ActivityPanel: (props: React.ComponentProps<typeof ActivityPanel>) => {
      // Static React rendering alone does not enforce the Next.js RSC boundary.
      // Exercise the populated activity branch and reject callbacks in its DTO.
      JSON.stringify(props, (key, value) => {
        assert.notEqual(typeof value, "function", `ActivityPanel prop ${key} must be serializable`);
        return value;
      });
      checkedActivityProps = true;
      activityProps = props;
      return h("div", { id: "activity-root" }, h(ActivityPanel, props));
    },
  });
  const {default:dashboard}=moduleAt(resolve("src/app/(app)/dashboard/page.tsx"));
  const {AppShell}=moduleAt(resolve("src/components/design/app-shell.tsx"));
  const pages = readdirSync("src/app/(app)", {recursive:true,withFileTypes:true})
    .filter(entry=>entry.isFile() && entry.name==="page.tsx");
  assert.ok(pages.length>40,"Authenticated route inventory is included");
  const originalFixturePath=fixturePath;
  for(const entry of pages){
    fixturePath=entry.parentPath.replace(/^src\/app\/\(app\)/,"").replace(/\[[^\]]+\]/g,"synthetic");
    const shell=renderToStaticMarkup(h(AppShell,{sidebarProps:{userName:"Sofia Marini",userPlan:"Pro"}},h("span",null,"Route check")));
    assert.match(shell,/class="[^"]*\bcohesive-workspace\b/,fixturePath+" inherits the shared visual system");
  }
  fixturePath=originalFixturePath;
  console.log(`PASS ${pages.length} authenticated route entries inherit the same workspace shell`);
  if(process.env.WORKSPACE_SHELL_ONLY) return;

  const rendered=renderToStaticMarkup(h(AppShell,{sidebarProps:{userName:"Sofia Marini",userPlan:"Pro",applicationsCount:42}},await dashboard()));
  assert.ok(rendered.indexOf('class="dash-kpis"')<rendered.indexOf('class="dash-command"') && rendered.indexOf('class="dash-command"')<rendered.indexOf('class="dash-grid"'), "Key metrics, actions and reports follow the same visual and keyboard order");
  assert.ok(checkedActivityProps, "The dashboard fixture renders the populated activity panel");
  const font = readFileSync("src/components/landing/fonts/InstrumentSerif-Regular.ttf").toString("base64");
  const compiledCss=buildDashboardFixtureCss(cssFiles).replace(
    /url\(["']?[^)"']*InstrumentSerif-Regular\.ttf["']?\)/, `url("data:font/ttf;base64,${font}")`,
  );
  const client=await build({stdin:{contents:`import React from "react";import {createRoot,hydrateRoot} from "react-dom/client";
import {DashboardActivityChart} from "./src/components/dashboard-activity-chart";
import {ActivityPanel} from "./src/components/ui-premium/activity-panel";
hydrateRoot(document.getElementById("activity-root"), <ActivityPanel {...${JSON.stringify(activityProps)}} />);
hydrateRoot(document.querySelector(".dash-trend .pm-pad"),<DashboardActivityChart weeks={${JSON.stringify(weeks)}} locale="it" />);
import {DashboardCvPreview} from "./src/components/dashboard-cv-preview";
import {DashboardCvPaper} from "./src/components/dashboard-cv-paper";
createRoot(document.getElementById("cv-preview-root")).render(<DashboardCvPreview lang="it" summary={<span style={{display:"contents"}} dangerouslySetInnerHTML={{__html:${JSON.stringify(cvSummaryMarkup)}}} />}><DashboardCvPaper profile={${JSON.stringify(profile)}} name="Sofia Marini" lang="it" /></DashboardCvPreview>);`,
    resolveDir:process.cwd(),loader:"tsx"},bundle:true,jsx:"automatic",write:false,define:{"process.env.NODE_ENV":'"production"'},
    plugins:[{name:"fixture-next-link",setup(build){
      build.onResolve({filter:/^next\/link$/},()=>({path:"next-link",namespace:"fixture"}));
      build.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:'import React from "react"; export default function Link(props) { return React.createElement("a", props); }',resolveDir:process.cwd()}));
    }}]});
  const pkg=(await import("@sparticuz/chromium")).default; pkg.setGraphicsMode=false;
  const browser=await chromium.launch({executablePath:await pkg.executablePath(),args:pkg.args,headless:true});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,hasTouch:true,reducedMotion:"reduce"});
    page.on("pageerror",error=>console.error(error.message));
    await page.route("**/*",route=>route.abort());
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>${compiledCss}${fixtureCss}</style>
<body>${rendered}<span data-fixture-label>DATI DI ESEMPIO</span></body>`);
    const commonBackdrop = await page.locator(".lavorai-main").evaluate(el=>getComputedStyle(el).backgroundImage);
    assert.match(commonBackdrop,/radial-gradient/);
    await page.addScriptTag({content:client.outputFiles![0].text});
    await page.getByRole("button",{name:"Anteprima CV"}).waitFor();
    assert.equal(await page.locator(".dash [data-kpi]").count(),5);
    assert.equal(await page.locator(".dash-command-next .pm-btn-primary").evaluate(el=>getComputedStyle(el).backgroundImage),"none");
    const primaryButton=page.locator(".dash-command-next .pm-btn-primary");
    const secondaryButton=page.locator(".pm-topbar-btn");
    const primaryFill=await primaryButton.evaluate(el=>getComputedStyle(el).backgroundColor);
    assert.equal(await secondaryButton.evaluate(el=>getComputedStyle(el).backgroundImage),"none");
    assert.notEqual(await secondaryButton.evaluate(el=>getComputedStyle(el).backgroundColor),primaryFill);
    await secondaryButton.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    assert.equal(await secondaryButton.evaluate(el=>getComputedStyle(el).outlineStyle),"solid");
    assert.equal(await page.locator(".peak-kpi-icon > svg").first().evaluate(el=>getComputedStyle(el).strokeWidth),"1.7px");
    assert.notEqual(await page.locator(".dash-panel").first().evaluate(el=>getComputedStyle(el).boxShadow),"none");
    await secondaryButton.blur();
    assert.equal(await page.locator(".dash .peak-kpi-icon").count(),5);
    assert.equal(await page.locator(".dash-stat .peak-kpi-stroke").count(),3,"No synthetic sparklines for totals without history");
    assert.equal(await page.locator(".dash-stat .peak-kpi-field").count(),5,"All metrics use the same structure");
    const artwork = await page.locator(".dash-stat .peak-kpi-field").first().evaluate(node => getComputedStyle(node).backgroundImage);
    assert.match(artwork,/radial-gradient/,"The dashboard uses the live palette for the chart’s field");
    assert.equal(await page.locator(".dash-stat.is-static .peak-kpi-field").first().evaluate(node=>getComputedStyle(node).backgroundImage),"none","Metrics without history do not get a decorative glow");
    const [evidenceInk, warningInk, ordinaryInk] = await page.locator(".dash-stat .peak-kpi-icon").evaluateAll(nodes=>[0,1,4].map(i=>getComputedStyle(nodes[i]).color));
    assert.equal(new Set([evidenceInk, warningInk, ordinaryInk]).size,3,"Evidence and warnings remain visually distinct from ordinary metrics");
    const seriesInk = await page.locator(".dash-stat .peak-kpi-stroke").evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).color));
    assert.equal(new Set(seriesInk).size,2,"Confirmed sends and other activity retain two identifiable series colors");
    const darkBackdrop=await page.locator(".lavorai-main").evaluate(el=>getComputedStyle(el).backgroundImage);
    assert.match(darkBackdrop,/rgba\(0, 239, 160, 0.14\)/,"Preserve the deployed mint radial in dark mode");
    assert.equal(await page.locator(".dash-stat.has-history .peak-kpi-dot").count(),3,"Varying real history gets a peak marker");
    assert.equal(await page.locator(".dash-stat.is-static .peak-kpi-dot").count(),0,"Summary-only metrics never get a fake peak");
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
    const feed = page.locator(".dash-feed");
    const rows = feed.locator(".pm-activity-list > li > a");
    const nextActivity = feed.getByRole("button", { name: "Pagina successiva" });
    const previousActivity = feed.getByRole("button", { name: "Pagina precedente" });
    assert.equal(await rows.count(), 4, "Only four activity rows appear above the pager");
    assert.ok(await previousActivity.isDisabled());
    const firstPage = await rows.evaluateAll(links => links.map(link => link.getAttribute("href")));
    await nextActivity.click();
    await feed.getByRole("status").filter({hasText: /Pagina 2 di/}).waitFor();
    assert.ok(await rows.count() > 0 && await rows.count() <= 4);
    const secondPage = await rows.evaluateAll(links => links.map(link => link.getAttribute("href")));
    assert.ok(secondPage.every(href => !firstPage.includes(href)), "Next page exposes older rows");
    await previousActivity.click();
    await feed.getByRole("status").filter({hasText: /Pagina 1 di/}).waitFor();
    assert.deepEqual(await rows.evaluateAll(links => links.map(link => link.getAttribute("href"))), firstPage);
    await nextActivity.click();
    await feed.getByRole("status").filter({hasText: /Pagina 2 di/}).waitFor();
    await feed.getByRole("tab", {name: "Da fare"}).click();
    await feed.getByRole("tab", {name: "Tutte"}).click();
    await feed.getByRole("status").filter({hasText: /Pagina 1 di/}).waitFor();
    assert.deepEqual(await rows.evaluateAll(links => links.map(link => link.getAttribute("href"))), firstPage);
    assert.equal(await page.locator(".dash-activity .pm-row").count(),3,"Home shows just three most recent items");
    assert.equal(await page.locator(".dash-progress, .dash-todo, .dash-interviews").count(),0,"No duplicate overview panels");
    assert.equal(await page.locator(".dash-activity .pm-link").getAttribute("href"),"/applications");
    assert.equal(await page.locator(".dash-trend .pm-link").getAttribute("href"),"/analytics");
    assert.equal(await page.locator(".dash details, .dash [hidden]").count(),0);
    const preview=page.getByRole("button",{name:"Anteprima CV"});
    const modal=page.getByRole("dialog",{name:"Anteprima CV"});
    const close=modal.getByRole("button",{name:"Chiudi anteprima"});
    assert.equal(await modal.isVisible(),false,"No full CV on the dashboard before opening");
    assert.ok(await page.locator(".dash-cv-panel").evaluate(el=>el.getBoundingClientRect().height<280),"Dashboard CV is a compact summary");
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
    const metricRegionsSeparate=()=>page.locator(".peak-kpi-card.has-history").evaluateAll(cards=>cards.every(card=>{
      const plot=card.querySelector(".peak-kpi-plot")!.getBoundingClientRect();
      const value=card.querySelector(".peak-kpi-reading")!.getBoundingClientRect();
      const footer=card.querySelector(".peak-kpi-footer")?.getBoundingClientRect();
      const noHorizontalOverlap=plot.left>=value.right-1 || plot.right<=value.left+1;
      return plot.width>0 && plot.height>=24 && noHorizontalOverlap && (!footer || footer.top>=Math.max(plot.bottom,value.bottom)-1);
    }));
    assert.ok(await metricRegionsSeparate(),"Overview chart and value have their own columns and the context remains underneath");
    assert.equal(await desktopRows(),1,"Desktop KPIs share one row");
    assert.ok(await page.locator(".dash").evaluate(dash => {
      const kpis=dash.querySelector(".dash-kpis")!.getBoundingClientRect();
      const actions=dash.querySelector(".dash-command")!.getBoundingClientRect();
      return kpis.bottom<=actions.top;
    }),"KPIs lead visually and in document order");
    assert.equal(await page.locator(".dash .has-history .peak-kpi-plot").count(),3,"Only genuine historical KPI series are drawn");
    const signature=() => page.locator(".peak-kpi-card").first().evaluate(node=>{
      const css=getComputedStyle(node);
      const label=getComputedStyle(node.querySelector(".peak-kpi-label")!);
      return [css.backgroundColor,css.borderTopColor,css.borderTopLeftRadius,css.paddingInlineStart,label.fontWeight];
    });
    const dashboardCardSignature=await signature();
    assert.equal(await page.locator(".dash-stat .peak-kpi-hint").count(),5,"Each KPI explains what it counts");
    assert.equal(await page.locator(".dash-stat .peak-kpi-caption").count(),5);
    assert.deepEqual(await page.locator(".dash-stat-period").allTextContents(),["16 eventi · 30 gg","8 eventi · 30 gg","3 eventi · 30 gg"]);
    assert.equal(await page.locator('.pm-sidebar a[aria-current="page"]').getAttribute("href"),"/dashboard");
    // KPI tiles + panels share radius; command-jobs is intentionally a mint focal surface.
    const radii=()=>page.locator(".dash-panel").evaluateAll(nodes=>new Set(nodes.map(el=>getComputedStyle(el).borderTopLeftRadius)).size);
    assert.equal(await radii(),1,"Primary cards share one radius in dark mode");
    assert.equal(await page.locator(".dash-command-jobs").evaluate(el=>getComputedStyle(el).backgroundImage),await page.locator(".dash-panel").first().evaluate(el=>getComputedStyle(el).backgroundImage),"Matching roles shares the existing surface instead of introducing a separate highlight");
    const noPanelOverlap = async () => {
      const collisions = await page.locator(".dash-grid").evaluate(grid=>{
        const bounds=grid.getBoundingClientRect();
        const panels=Array.from(grid.querySelectorAll(":scope > section"), section=>section.getBoundingClientRect());
        const outside=panels.some(panel=>panel.left < bounds.left - 1 || panel.right > bounds.right + 1);
        return outside || panels.some((a,i)=>panels.slice(i + 1).some(b=>a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1));
      });
      assert.equal(collisions,false,"Dashboard panels stay inside the grid without overlap");
    };
    await noPanelOverlap();
    const [trendTop,feedTop] = await page.locator(".dash-trend, .dash-feed").evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().top));
    assert.ok(Math.abs(trendTop-feedTop)<=1,"Desktop shows the trend and activity together");
    const opportunitiesTile=page.locator("a.dash-command-jobs");
    assert.equal(await opportunitiesTile.getAttribute("href"),"/discover");
    assert.match(await opportunitiesTile.innerText(),/24/);
    assert.match(await opportunitiesTile.innerText(),/Offerte compatibili/i);
    const placement=await page.locator(".dash-command-jobs, .dash-cv-panel").evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().right));
    assert.ok(Math.abs(placement[0]-placement[1])<2,"Opportunity tile aligns with CV column edge");
    assert.equal(await page.locator(".dash-activity .pm-row").count(),3);
    assert.ok(await page.locator(".dash-feed .pm-activity, .dash-feed .pm-empty").count(),"Activity feed surface is present");
    // First screen: greeting + KPIs + command rows must fit above the fold on 1440×900.
    const firstScreenBottom=await page.locator(".dash-command").evaluate(el=>el.getBoundingClientRect().bottom);
    assert.ok(firstScreenBottom<=520,`KPIs and command rows should stay high on desktop: ${firstScreenBottom}`);
    const resetDashboardScroll = () => page.evaluate(() => {
      for (let el: HTMLElement | null = document.querySelector(".dash"); el; el=el.parentElement) el.scrollTop=0;
      window.scrollTo(0, 0);
    });
    await resetDashboardScroll();
    const assertFullOverview = async () => {
      const bounds = await page.locator(".dash-trend, .dash-feed, .dash-activity, .dash-cv-panel").evaluateAll(cards => cards.map(card => ({
        name: card.getAttribute("aria-labelledby"),
        bottom: Math.ceil(card.getBoundingClientRect().bottom),
        viewport: innerHeight,
      })));
      assert.equal(bounds.length, 4, "All four panels remain in the document");
      for (const {name,bottom,viewport} of bounds) assert.ok(bottom<=viewport,`${name} ends at ${bottom}px in a ${viewport}px viewport`);
      assert.ok(await page.locator(".dash .pm-activity-row, .dash .dash-app-row, .dash .dash-cv-trigger").count() >= 8,"All current rows and the CV button remain on the overview");
      const unclipped = await page.locator(".dash .pm-activity-row, .dash .dash-app-row, .dash .dash-cv-trigger, .dash .pm-activity-pagination button").evaluateAll(controls=>controls.every(control=>{
        const item=control.getBoundingClientRect();
        const panel=control.closest(".dash-panel")!.getBoundingClientRect();
        return item.width>0 && item.height>0 && item.top>=panel.top && item.bottom<=panel.bottom+1 && item.bottom<=innerHeight+1;
      }));
      assert.ok(unclipped,"Rows, activity pager, and CV control are inside the actual panels and first viewport");
    };
    await assertFullOverview();
    const [barBottom,greetingTop] = await page.locator(".workspace-topbar, .dash-greeting").evaluateAll(nodes=>[nodes[0].getBoundingClientRect().bottom,nodes[1].getBoundingClientRect().top]);
    assert.ok(greetingTop >= barBottom - 1,"The dashboard greeting clears the desktop top bar");
    if(process.env.DASHBOARD_FIXTURE_SCREENSHOT){await preview.blur();await page.screenshot({path:process.env.DASHBOARD_FIXTURE_SCREENSHOT,fullPage:true});}
    const painted=()=>page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    await page.setViewportSize({width:1280,height:800});
    await painted();
    assert.equal(await desktopRows(),1,"Laptop KPIs share one row");
    await resetDashboardScroll();
    await assertFullOverview();
    await noPanelOverlap();
    assert.ok(await page.locator(".dash-command").evaluate(el=>el.getBoundingClientRect().bottom<=480),"Laptop KPIs + command stay high");
    await page.setViewportSize({width:1024,height:768});
    await painted();
    assert.equal(await desktopRows(),1,"The already-live 1024px KPI breakpoint stays in one row");
    assert.ok(await page.locator(".lavorai-main").evaluate(el=>el.scrollWidth===el.clientWidth),"No horizontal overflow at the 1024px breakpoint");
    await page.setViewportSize({width:1280,height:800});
    await painted();
    await resetDashboardScroll();
    await page.locator(".workspace-topbar").hover();
    await page.evaluate(()=>document.documentElement.dataset.theme="light");
    await painted();
    assert.equal(await desktopRows(),1);
    assert.equal(await radii(),1,"Primary cards share one radius in light mode");
    assert.ok(await page.locator(".dash-command").evaluate(el=>el.getBoundingClientRect().bottom<=480),"Laptop KPIs + command stay high in light mode");
    await assertFullOverview();
    const lightPanel=await page.locator(".dash .dash-panel").first().evaluate(el=>getComputedStyle(el).backgroundImage);
    assert.match(lightPanel,/rgb\(244, 250, 246\)/,"Dashboard panels keep their own palette");
    const lightBackdrop=await page.locator(".lavorai-main").evaluate(el=>getComputedStyle(el).backgroundImage);
    assert.match(lightBackdrop,/rgb\(238, 245, 241\)/,"Preserve the deployed light background");
    const lightCardSignature=await signature();
    assert.notEqual(lightCardSignature[0],dashboardCardSignature[0],"Light preference changes the shared KPI surface");
    assert.equal(await page.locator(".dash-stat .peak-kpi-stroke").count(),3,"Light theme does not invent missing history");
    await page.evaluate(()=>{
      // This static shell does not hydrate ThemePill; reflect its light
      // state in the screenshot while preserving the original behavior.
      const pill=document.querySelector<HTMLElement>(".pm-theme-pill");
      if(pill) pill.dataset.active="light";
      document.getElementById("pm-theme-opt-light")?.setAttribute("aria-checked","true");
      document.getElementById("pm-theme-opt-dark")?.setAttribute("aria-checked","false");
    });
    if(process.env.DASHBOARD_SATIN_SCREENSHOT){
      await page.setViewportSize({width:1366,height:768});
      await painted();
      await resetDashboardScroll();
      await assertFullOverview();
      await page.evaluate(()=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();});
      await page.screenshot({path:process.env.DASHBOARD_SATIN_SCREENSHOT});
    }
    await page.setViewportSize({width:390,height:844});
    await painted();
    await resetDashboardScroll();
    await noPanelOverlap();
    if(process.env.DASHBOARD_SATIN_MOBILE_SCREENSHOT)
      await page.screenshot({path:process.env.DASHBOARD_SATIN_MOBILE_SCREENSHOT,fullPage:true});
    await page.evaluate(()=>{
      delete document.documentElement.dataset.theme;
      const pill=document.querySelector<HTMLElement>(".pm-theme-pill");
      if(pill) pill.dataset.active="dark";
      document.getElementById("pm-theme-opt-light")?.setAttribute("aria-checked","false");
      document.getElementById("pm-theme-opt-dark")?.setAttribute("aria-checked","true");
    });
    await page.setViewportSize({width:1366,height:768});
    await painted();
    await resetDashboardScroll();
    await assertFullOverview();
    if(process.env.DASHBOARD_LAPTOP_SCREENSHOT)await page.screenshot({path:process.env.DASHBOARD_LAPTOP_SCREENSHOT});
    await page.setViewportSize({width:390,height:844});
    await painted();
    await noPanelOverlap();
    await resetDashboardScroll();
    if(process.env.DASHBOARD_FIXTURE_MOBILE_SCREENSHOT)await page.screenshot({path:process.env.DASHBOARD_FIXTURE_MOBILE_SCREENSHOT,fullPage:true});
    // Mobile first screen: KPIs visible early; command rows compact; bottom nav clearance.
    const mobileLayout=await page.evaluate(()=>{
      const greeting=document.querySelector(".dash-greeting")?.getBoundingClientRect();
      const kpis=document.querySelector(".dash-kpis")?.getBoundingClientRect();
      const command=document.querySelector(".dash-command")?.getBoundingClientRect();
      const offers=document.querySelector('[data-kpi="offers"]')?.getBoundingClientRect();
      const nav=document.querySelector(".lavorai-mobile-bottom-nav")?.getBoundingClientRect();
      return {
        greetingH:greeting?.height??0,
        kpisTop:kpis?.top??0,
        commandH:command?.height??0,
        offersBottom:offers?.bottom??0,
        navTop:nav?.top??0,
        kpiRows:new Set([...document.querySelectorAll("[data-kpi]")].map(n=>Math.round(n.getBoundingClientRect().top))).size,
      };
    });
    assert.ok(mobileLayout.greetingH<=40,`Greeting should stay compact on mobile: ${mobileLayout.greetingH}`);
    assert.ok(mobileLayout.kpisTop<=235,`KPIs should appear early on mobile: ${mobileLayout.kpisTop}`);
    assert.ok(mobileLayout.commandH<=88,`Command rows should stay compact on mobile: ${mobileLayout.commandH}`);
    assert.ok(mobileLayout.kpiRows>=2,"Mobile KPIs wrap to multiple rows");
    assert.ok(await metricRegionsSeparate(),"The metric context does not overlay the chart on a phone");
    const mobileOffer = page.locator('.dash-stat[data-kpi="offers"]');
    assert.equal(await mobileOffer.locator(".peak-kpi-plot").count(),0,"The compact offer tile has no fabricated history");
    const mobileOfferHeight=await mobileOffer.evaluate(el=>el.getBoundingClientRect().height);
    assert.ok(mobileOfferHeight<=80,`The full-width offer total stays compact on a phone: ${mobileOfferHeight}px`);
    assert.ok(mobileLayout.offersBottom<=mobileLayout.navTop-4,`Offerte tile must clear bottom nav: offers ${mobileLayout.offersBottom} vs nav ${mobileLayout.navTop}`);
    const kpiValueTops=await page.locator(".dash-stat .peak-kpi-value").evaluateAll(nodes=>nodes.slice(0,2).map(el=>Math.round(el.getBoundingClientRect().top)));
    assert.ok(Math.abs(kpiValueTops[0]-kpiValueTops[1])<=2,`Paired KPI values should share a baseline: ${kpiValueTops}`);
    const activityClip=await page.locator(".dash-feed .pm-activity-list > li").evaluateAll(nodes=>{
      const body=document.querySelector(".dash-feed .pm-activity-body") as HTMLElement|null;
      const panel=document.querySelector(".dash-feed") as HTMLElement|null;
      const box=(body??panel)?.getBoundingClientRect();
      if(!box)return ["missing-container"];
      return nodes.flatMap(li=>{
        const r=li.getBoundingClientRect();
        const intersects=r.bottom>box.top+1&&r.top<box.bottom-1;
        const fullyInside=r.top>=box.top-1&&r.bottom<=box.bottom+1;
        return intersects&&!fullyInside?[`${(li.textContent||"").trim().slice(0,24)}:${Math.round(r.bottom-box.bottom)}`]:[];
      });
    });
    assert.equal(activityClip.length,0,`Activity list must not clip mid-row: ${activityClip}`);
    await weekly.tap();
    assert.equal(await weekly.getAttribute("aria-pressed"),"true");
    await preview.locator(".dash-cv-identity-text strong").tap();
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
    const mobilePlacement=await page.locator(".dash-command-next, .dash-command-jobs").evaluateAll(nodes=>nodes.map(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,top:el.getBoundingClientRect().top})));
    assert.ok(mobilePlacement[0].right<=mobilePlacement[1].left && Math.abs(mobilePlacement[0].top-mobilePlacement[1].top)<2,"The primary action and secondary offer link fit on one phone row");
    assert.equal(await page.getByRole("link",{name:"Gestisci CV",exact:true}).getAttribute("href"),"/cv");
    const Analytics = moduleAt(resolve("src/app/(app)/analytics/page.tsx")).default;
    const Applications = moduleAt(resolve("src/app/(app)/applications/page.tsx")).default;
    const { Kpi, KpiTrendCard, SectionCard, PageTitle } = moduleAt(resolve("src/app/(app)/admin/_ui.tsx"));
    const adminGrid = h("div", { className: "adm-page", style:{paddingBlock:"18px"} }, h(PageTitle,{title:"Panoramica KPI",sub:"Esempi dei riquadri usati nell’area admin."}), h("div", { style: { display:"grid", gap:12, gridTemplateColumns:"repeat(4,minmax(0,1fr))" } },
      h(Kpi, { label:"Nuovi utenti", value:12345, sub:"Ultimi 30 giorni" }),
      h(KpiTrendCard, { label:"Invii confermati", value:42, sub:"Serie misurata", series:[1,2,7,0,9], href:"/admin/delivery" }),
      h(KpiTrendCard, { label:"Nuovi profili", value:19, sub:"Serie misurata", series:[2,1,7,4,5], sparkKind:"bars" }),
      h(SectionCard, { label:"Utenti attivi", metric:123, metricSub:"Accessi", href:"/admin/users", desc:"Apri il rapporto" }),
    ));
    const routes = [
      { name:"analytics", view:await Analytics({searchParams:Promise.resolve({days:"30"})}), count:3, plots:2, first:".an-overview" },
      { name:"applications", view:h(Applications), count:5, plots:0, first:".apps-toolbar" },
      { name:"admin", view:adminGrid, count:4, plots:1, first:".adm-page" },
    ];
    for (const {name,view,count,plots,first} of routes) {
      fixturePath = name === "admin" ? "/admin" : `/${name}`;
      const routeMarkup=renderToStaticMarkup(h(AppShell,{sidebarProps:{userName:"Sofia Marini",userPlan:"Pro",applicationsCount:42}},view));
      assert.match(routeMarkup,/class="[^"]*cohesive-workspace/);
      if(name==="analytics" || name==="applications") {
        const heading=routeMarkup.match(/<header class="pm-page-head(?: [^"]*)?">[\s\S]*?<\/header>/)?.[0];
        assert.ok(heading?.includes("<h1"));
        assert.doesNotMatch(heading!,/<p(?:>| )/);
      }
      await page.setContent(`<!doctype html><meta charset="utf-8"><style>${compiledCss}${fixtureCss}</style><body>${routeMarkup}<span data-fixture-label>DATI DI ESEMPIO</span></body>`);
      const sizes = [[1440,900],[1366,768],[1280,800],...(name==="analytics"?[[1024,768],[768,900]]:[]),[390,844],[320,720]];
      for (const [width,height] of sizes) {
        await page.setViewportSize({width,height});
        for (const theme of ["dark","light"]) {
          await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
          await painted();
          assert.equal(await page.locator(".peak-kpi-card").count(),count,`${name}: all cards use the shared design`);
          assert.equal(await page.locator(".peak-kpi-stroke").count(),plots,`${name}: only real historical series render a line`);
          assert.ok(await metricRegionsSeparate(),`${name} ${theme} ${width}: supporting context stays clear of the plot`);
          if (width>=1280) assert.deepEqual(await signature(),theme==="dark"?dashboardCardSignature:lightCardSignature,`${name}: shares the Dashboard and admin KPI foundation`);
          const surfaces = await page.locator(".peak-kpi-card").evaluateAll(cards=>cards.map(card=>getComputedStyle(card).backgroundColor));
          assert.equal(new Set(surfaces).size, 1, `${name} ${theme} ${width}: metric surfaces are consistent, accents stay inside the card`);
          assert.ok(await page.locator(".lavorai-main").evaluate(el=>el.scrollWidth===el.clientWidth),`${name} ${theme} ${width}: no horizontal overflow`);
          const cardsFit=await page.locator(".peak-kpi-card").evaluateAll(cards=>cards.every(card=>{
            const outer=card.getBoundingClientRect();
            return Array.from(card.querySelectorAll(".peak-kpi-value, .peak-kpi-label, .peak-kpi-hint")).every(node=>{
              const inner=node.getBoundingClientRect();
              return inner.left>=outer.left-1&&inner.right<=outer.right+1&&inner.bottom<=outer.bottom+1;
            });
          }));
          assert.ok(cardsFit,`${name} ${theme} ${width}: card text fits`);
          if (width>=1280) assert.ok(await page.locator(first).evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),`${name}: KPI row and primary controls fit the first view`);
          if(name==="analytics") {
            assert.ok(await page.getByText("42 Accettate dall’ATS", {exact:true}).isVisible(),"ATS receipts must not include email deliveries");
            assert.equal(await page.locator('[data-metric="recorded-outcomes"]').innerText(),"74");
            assert.deepEqual(await page.locator('.an-outcomes [data-confirmed=true]').allTextContents(),["42 Accettate dall’ATS"]);
            assert.ok(await page.getByText("8 Email consegnate", {exact:true}).isVisible());
            assert.equal(await page.getByRole("link",{name:"Vedi candidature"}).getAttribute("href"),"/applications");
            if(width>=1280) {
              const structure=await page.locator(".analytics").evaluate(root=>{
                const [kpis,trend,outcomes,roles,quality]=[".an-steps",".an-trend",".an-outcomes-card",".an-role-card","#an-quality-title"].map(selector=>root.querySelector(selector)!.getBoundingClientRect());
                const plot=root.querySelector(".pm-trend-plot")!.getBoundingClientRect();
                return {kpis:kpis.bottom,trend:trend.top,outcomes:outcomes.top,roles:roles.top,rolesBottom:roles.bottom,quality:quality.top,chartIsWider:trend.width>outcomes.width,plotHeight:plot.height};
              });
              assert.ok(structure.kpis<=structure.trend && Math.abs(structure.outcomes-structure.trend)<2 && structure.chartIsWider && structure.plotHeight>=132,
                "The full-width KPI row leads to an enlarged chart with a separate delivery-proof panel");
              assert.ok(Math.abs(structure.quality-structure.roles)<48 && structure.rolesBottom<=height,JSON.stringify({width,height,theme,structure}));
            }
            if(width===1366 && theme==="dark" && process.env.ANALYTICS_REFERENCE_SCREENSHOT)
              await page.screenshot({path:process.env.ANALYTICS_REFERENCE_SCREENSHOT});
            if(width===390 && theme==="dark" && process.env.ANALYTICS_MOBILE_SCREENSHOT)
              await page.screenshot({path:process.env.ANALYTICS_MOBILE_SCREENSHOT,fullPage:true});
          }

        }
        await page.evaluate(()=>delete document.documentElement.dataset.theme);
        if(width===1440 && process.env.DASHBOARD_FIXTURE_OTHER_SCREENSHOTS) await page.screenshot({path:join(process.env.DASHBOARD_FIXTURE_OTHER_SCREENSHOTS,`LavorAI-${name}.png`)});
      }
    }
    deliveryOnlyAnalytics = true;
    fixturePath = "/analytics";
    const deliveryOnly = renderToStaticMarkup(h(AppShell,{sidebarProps:{userName:"Sofia Marini",userPlan:"Pro"}},await Analytics({searchParams:Promise.resolve({days:"30"})})));
    deliveryOnlyAnalytics = false;
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>${compiledCss}${fixtureCss}</style><body>${deliveryOnly}</body>`);
    assert.equal(await page.locator('[data-metric="recorded-outcomes"]').innerText(),"3","All three displayed outcomes contribute to the panel total");
    assert.equal(await page.locator("[data-kpi=analytics-sent] .peak-kpi-value").innerText(),"0");
    assert.equal(await page.locator(".an-outcomes [data-confirmed=true]").count(),0);
    assert.deepEqual(await page.locator(".an-outcomes li").allTextContents(),["1 Email consegnate","1 Inviate, nessun rimbalzo","1 Esito sconosciuto"]);
    assert.equal(await page.locator(".an-trend .pm-trend-plot").count(),0,"Mail server outcomes do not become proof-qualified chart points");
    console.log("PASS Analisi: all displayed outcomes summed, no email-server delivery counted as proof");
    const fakeUser = { id:"fixture-owner", name:"Sofia Marini", email:"demo@example.invalid", tier:"pro", subscriptionStatus:"active", createdAt:now, onboardedAt:now, signupSource:"google" };
    const fakeApps = records.map((rec,i)=>({ ...rec, status:i%2?"success":"failed", replyCount:i%2, lastReplyKind:i===1?"colloquio":null, userStatus:null, atsScore:84, user:fakeUser }));
    const fakePrisma = new Proxy({}, {get:(_,table)=>({
      count:async()=>table==="application"?6:4, findUnique:async()=>null, findMany:async()=>table==="user"?[fakeUser]:table==="application"?fakeApps:table==="job"?fakeApps.map(app=>app.job):[],
    })});
    fixtures.set("@/lib/db",{prisma:fakePrisma});
    fixtures.set("@/lib/admin",{isAdmin:()=>true,isTestAccount:()=>false});
    fixtures.set("@/lib/admin-alerts",{getAdminAlerts:async()=>[]});
    fixtures.set("@/components/admin-bell",{AdminBell:()=>h("button",{"aria-label":"Notifiche admin",type:"button",className:"adm-btn",style:{inlineSize:30,padding:5}},h("svg",{width:15,height:15,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","aria-hidden":true},h("path",{d:"M18 8a6 6 0 0 0-12 0c0 6-3 6-3 8h18c0-2-3-2-3-8M10 20h4"})))});
    fixtures.set("@/components/admin-mobile-nav",{AdminMobileNav:()=>null});
    fixtures.set("@/components/admin-auto-refresh",{AdminAutoRefresh:()=>null});
    fixtures.set("@/components/admin-range-select",{AdminRangeSelect:({value=14}:{value?:number})=>h("select",{"aria-label":"Periodo",className:"adm-btn",defaultValue:String(value)},[7,14,30].map(days=>h("option",{value:days,key:days},`Ultimi ${days} giorni`)))});
    fixtures.set("@/lib/billing",{TIERS:{free:{monthlyApplications:5},pro:{price:19.99,monthlyApplications:100},pro_plus:{price:39.99,monthlyApplications:200}}});
    fixtures.set("@/components/admin-topbar",{AdminTopbar:moduleAt(resolve("src/components/admin-topbar.tsx")).AdminTopbar});
    const AdminOverview = moduleAt(resolve("src/app/(app)/admin/page.tsx")).default;
    const AdminLayout = moduleAt(resolve("src/app/(app)/admin/layout.tsx")).default;
    fixturePath="/admin";
    const adminMarkup = renderToStaticMarkup(h(AppShell,{sidebarProps:{userName:"Sofia Marini",userPlan:"Pro",applicationsCount:42}},await AdminLayout({children:await AdminOverview({})})));
    const densityCss = readFileSync("src/app/(app)/admin/admin-density.css","utf8") + "\n" + readFileSync("src/app/(app)/admin/product/product.css","utf8") + "\n" + readFileSync("src/components/admin-traffic.css","utf8");
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>${compiledCss}${fixtureCss}${densityCss}</style><body>${adminMarkup}<span data-fixture-label>DATI DI ESEMPIO</span></body>`);
    for (const [width,height] of [[1440,900],[1366,768],[1101,768],[900,768],[390,844],[320,720]]) {
      await page.setViewportSize({width,height});
      for (const theme of ["dark","light"]) {
        await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
        await painted();
        assert.equal(await page.locator(".adm-root .workspace-topbar").count(),1);
        assert.equal(await page.getByRole("combobox",{name:"Periodo"}).count(),1,"One page-level period selector");
        assert.equal(await page.locator(".adm-root .workspace-topbar").evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
        assert.equal(await page.locator(".adm-overview .peak-kpi-card").count(),5);
        assert.equal(await page.locator(".adm-overview .adm-card").count(),8);
        assert.equal(await page.locator(".adm-overview .adm-funnel-row").count(),13);
        assert.equal(await page.locator(".adm-overview .adm-service-row").count(),7);
        const facts=await page.locator(".adm-overview").evaluate(screen=>{
          const panels=Array.from(screen.querySelectorAll(".adm-card"));
          const overflow=Array.from(screen.querySelectorAll(".adm-funnel-row, .adm-service-row, .adm-overview-donut")).some(e=>e.scrollWidth>e.clientWidth+1);
          return {
            overlap:panels.some((a,i)=>panels.slice(i+1).some(b=>{const x=a.getBoundingClientRect(),y=b.getBoundingClientRect();return Math.min(x.bottom,y.bottom)>Math.max(x.top,y.top)+1 && Math.min(x.right,y.right)>Math.max(x.left,y.left)+1;})),
            overflow, whole:screen.scrollWidth<=screen.clientWidth+1,
            overviewBottom:screen.querySelector(".adm-overview-primary")!.getBoundingClientRect().bottom,
            lastBottom:screen.querySelector(".adm-overview-breakdown")!.getBoundingClientRect().bottom,
          };
        });
        assert.ok(!facts.overlap && !facts.overflow && facts.whole,`Admin ${theme} ${width}: no overlapping or overflowing panels`);
        if(width>=1101) assert.ok(facts.overviewBottom<height,`Admin ${width}: KPIs, period, activity chart, and health above fold`);
        if(width===1366&&theme==="dark"&&process.env.ADMIN_DENSITY_SCREENSHOT)await page.screenshot({path:process.env.ADMIN_DENSITY_SCREENSHOT});
        if(width>=1366) assert.ok(facts.lastBottom<height,`Admin ${width}: funnels, breakdown, AI credits end at ${facts.lastBottom}, fold ${height}`);
      }
      await page.evaluate(()=>delete document.documentElement.dataset.theme);
      if(width===1366&&process.env.ADMIN_DENSITY_SCREENSHOT)await page.screenshot({path:process.env.ADMIN_DENSITY_SCREENSHOT});
    }
    const fixtureGrowth = {
      period:{days:30,label:"Ultimi 30 giorni"}, users:[fakeUser],currentUsers:[fakeUser],previousSignups:2,
      activePaid:[fakeUser],activationRate:32,activationUsers:[fakeUser],mrr:19.99,
      funnel:["Visite","Iscritti","Email verificate","CV caricati","Setup completato","Candidatura creata","Candidatura confermata","Checkout","Abbonamenti"].map((label,i)=>({label,value:90-i*9,href:`/admin/users?segment=fixture-${i}`})),
      drops:[{label:"CV caricati",drop:9}],
      upgradeReady:Array.from({length:8},(_,i)=>({id:`synthetic-${i}`,email:`demo-long-illustrative-${i}@example.invalid`,applications:12,score:61,completed:["Email verificata","CV caricato"]})),
      sourceRows:[["Google",12],["Diretto",3],["Community",1]],
      landingRows:[["/",12],["/candidature/come-funziona",2],["/offerte",1]],
      events:[], delivered:12, confirmed:10, appByStatus:[["awaiting_consent",3],["success",12],["needs_answers",5],["queued",1],["failed",2]],
    };
    fixtures.set("@/lib/admin-growth-metrics",{loadAdminGrowthMetrics:async()=>fixtureGrowth,adminPeriod:()=>fixtureGrowth.period});
    fixtures.set("@/lib/editorial",{nextEditorialTopic:()=>null});
    fixtures.set("@/components/admin-editorial-studio",{AdminEditorialStudio:()=>h("section",{className:"adm-card"},"Studio editoriale (fixture)")});
    const renderAdminRoute=async (name:string, component:any) => {
      fixturePath=`/admin/${name}`;
      const html=renderToStaticMarkup(h(AppShell,{sidebarProps:{userName:"Sofia Marini",userPlan:"Pro",applicationsCount:42,isAdmin:name==="traffic"}},await AdminLayout({children:await component({})})));
      await page.setContent(`<!doctype html><meta charset="utf-8"><style>${compiledCss}${fixtureCss}${densityCss}</style><body>${html}<span data-fixture-label>DATI DI ESEMPIO</span></body>`);
      assert.equal(await page.locator(".adm-pagetitle h1").count(),1,`${name}: title remains`);
      assert.equal(await page.locator(".adm-pagetitle p").count(),0,`${name}: no redundant introduction`);
      assert.equal(await page.locator(".adm-root .workspace-topbar").count(),1);
      assert.equal(await page.locator(".adm-root .workspace-topbar select[aria-label=Periodo]").count(),0);
      if(["jobs","delivery"].includes(name)) assert.equal(await page.getByRole("combobox",{name:"Periodo"}).count(),1);
      assert.equal(await page.locator(".adm-root .workspace-topbar").evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
      if(process.env.SYSTEM_PREVIEW && ["product","delivery","growth"].includes(name)){
        for(const [w,h] of [[1366,768],[390,844]]){
          await page.setViewportSize({width:w,height:h});
          await page.evaluate(()=>document.documentElement.dataset.theme="dark");
          await painted();
          await page.screenshot({path:join(process.env.SYSTEM_PREVIEW,`Admin-${name}-${w}.png`)});
        }
      }
    };
    const Growth=moduleAt(resolve("src/app/(app)/admin/growth/page.tsx")).default;
    await renderAdminRoute("growth",Growth);
    const rangeFixture = await build({stdin:{contents:`import {hydrateRoot} from "react-dom/client";
import {AdminPeriodPicker} from "./src/components/admin-period-picker";
const range = document.querySelector(".wk-period");
const wrapper = document.createElement("div");
range.before(wrapper);
wrapper.append(range);
hydrateRoot(wrapper, <AdminPeriodPicker range="30" />);`,
      resolveDir:process.cwd(),loader:"tsx"},bundle:true,jsx:"automatic",write:false,
      plugins:[{name:"fixture-period-navigation",setup(builder) {
        builder.onResolve({filter:/^next\/navigation$/},()=>({path:"next-navigation",namespace:"fixture-period"}));
        builder.onLoad({filter:/.*/,namespace:"fixture-period"},()=>({contents:'export const useRouter=()=>({push:(url)=>document.body.dataset.periodUrl=url}); export const usePathname=()=>"/admin/growth"; export const useSearchParams=()=>new URLSearchParams("source=fixture");'}));
      }}],
    });
    for(const [width,height] of [[1366,768],[1024,768],[390,844],[320,720]]){
      await page.setViewportSize({width,height});
      await painted();
      assert.equal(await page.locator(".adm-growth-stage").count(),9);
      assert.equal(await page.locator(".adm-growth-ready-row").count(),8);
      assert.equal(await page.locator(".adm-growth-attribution-row").count(),6);
      assert.equal(await page.locator(".adm-growth-stage").first().getAttribute("href"),"/admin/users?segment=fixture-0");
      assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),`Growth ${width}: no horizontal overflow`);
      if(width>=1366) {
        if(process.env.ADMIN_GROWTH_SCREENSHOT)await page.screenshot({path:process.env.ADMIN_GROWTH_SCREENSHOT});
        const bottom=await page.locator(".adm-growth-attribution").evaluate(el=>el.getBoundingClientRect().bottom);
        assert.ok(bottom<=height,`Growth acquisition and landing-page cards end at ${bottom}px in ${height}px`);
        assert.ok(await page.locator(".adm-growth-upgrade").evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),"Growth full existing upgrade teaser fits at 768px");
      }
    }
    await page.setViewportSize({width:1366,height:768});
    await page.addScriptTag({content:rangeFixture.outputFiles![0].text});
    const range = page.getByRole("group",{name:"Periodo"});
    const custom = range.getByRole("button",{name:"Personalizzato"});
    assert.equal(await range.getByRole("button",{name:"30g",exact:true}).getAttribute("aria-pressed"),"true");
    const selected = await range.getByRole("button",{name:"30g",exact:true}).evaluate(el=>getComputedStyle(el).backgroundColor);
    assert.notEqual(await custom.evaluate(el=>getComputedStyle(el).backgroundColor), selected);
    await custom.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button",{name:"Applica",exact:true}).waitFor();
    await page.setViewportSize({width:320,height:720});
    assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),"Custom date filters stay within a 320px workspace");
    assert.equal(await custom.getAttribute("aria-pressed"),"true");
    assert.equal(await page.getByRole("button",{name:"Applica",exact:true}).isEnabled(),false);
    await page.getByLabel("Data inizio",{exact:true}).fill("2026-12-01");
    await page.getByLabel("Data fine",{exact:true}).fill("2026-12-15");
    await page.getByRole("button",{name:"Applica",exact:true}).click();
    assert.equal(await page.locator("body").getAttribute("data-period-url"),"/admin/growth?source=fixture&range=custom&from=2026-12-01&to=2026-12-15");
    await range.getByRole("button",{name:"7g",exact:true}).click();
    assert.equal(await page.locator("body").getAttribute("data-period-url"),"/admin/growth?source=fixture&range=7");
    assert.equal(await page.getByLabel("Data inizio",{exact:true}).count(),0);
    console.log("PASS Growth period controls: keyboard, selection, custom dates and preservation of unrelated filters");

    const Revenue=moduleAt(resolve("src/app/(app)/admin/revenue/page.tsx")).default;
    await renderAdminRoute("revenue",Revenue);
    for(const [width,height] of [[1366,768],[390,844],[320,720]]){
      await page.setViewportSize({width,height});
      await painted();
      assert.equal(await page.locator(".adm-revenue-kpis .peak-kpi-card").count(),4);
      assert.deepEqual(await page.locator(".adm-revenue-steps dd").allTextContents(),["0","0","1"]);
      assert.equal(await page.locator(".adm-growth-ready-row").count(),8);
      assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),`Revenue ${width}: no horizontal overflow`);
      if(width>=1366) assert.ok(await page.locator(".adm-revenue-workspace").evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),"Revenue account counts and upgrade list fit at 768px");
    }
    const Outcomes=moduleAt(resolve("src/app/(app)/admin/outcomes/page.tsx")).default;
    await renderAdminRoute("outcomes",Outcomes);
    for(const [width,height] of [[1366,768],[390,844],[320,720]]){
      await page.setViewportSize({width,height});
      await painted();
      assert.equal(await page.locator(".adm-revenue-kpis .peak-kpi-card").count(),4);
      assert.deepEqual(await page.locator(".adm-outcomes-steps dd").allTextContents(),["12","10"]);
      assert.equal(await page.getByText("In raccolta",{exact:true}).count(),2,"Unmeasured outcomes remain labelled and unestimated");
      assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),`Outcomes ${width}: no horizontal overflow`);
      if(width>=1366) assert.ok(await page.locator(".adm-page").evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),"Outcomes view fits 768px");
    }
    fixtures.set("@/lib/activation-evidence",{loadActivationEvidence:async()=>({
      cohort:48, stages:Array.from({length:5},(_,index)=>({index,completed:48-index*7,entering:48,withoutEvidence:index*7})),
      firstConfirmed:12,recruiterResponse:4,unverifiedLegacy:0,observations:{card:5,googleStarts:9,googleFailures:null},
    })});
    fixtures.set("@/lib/admin-preference-report",{loadAdminPreferenceReport:async()=>({
      totalUsers:48, realUsers:48, internalUsers:0, excludedInternalUsers:0, coveragePercent:40, withRoles:19, withoutRoles:29,
      classificationPercent:0, classifiedUsers:0, sectors:{missingUsers:48}, roles:[], areas:[], missingPreferences:29, emptyRoles:0, invalidWithoutRoles:0,
      invalidRoleData:0, unclassifiedUsers:19, unclassifiedOnlyUsers:19, unclassifiedPairs:19,
    })});
    const Product = moduleAt(resolve("src/app/(app)/admin/product/page.tsx")).default;
    await renderAdminRoute("product",Product);
    for(const [width,height] of [[1366,768],[390,844],[320,720]]){
      await page.setViewportSize({width,height});
      await painted();
      assert.equal(await page.locator(".product-evidence tbody tr").count(),5);
      assert.equal(await page.locator(".product-status-list dt").count(),5);
      assert.equal(await page.getByRole("link",{name:"Preferenze: includi test"}).getAttribute("href"),"/admin/product?includeTest=1#preferenze");
      assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),`Product ${width}: no horizontal overflow`);
      if(width>=1366) assert.ok(await page.locator("#preferenze").evaluate(el=>el.getBoundingClientRect().top<=innerHeight),"Product preference section is in view below the activation and status panels");
    }
    const countries=["IT","US","BR","PT","ES","GB","SG","AU","RO","NZ","ZA","KR"].map((country,i)=>({country,count:1000-i*72}));
    const visitCount=countries.reduce((sum,c)=>sum+c.count,0);
    const visits=Array.from({length:visitCount},(_,i)=>({ts:new Date(+now-((i*13)%142)*3600_000),sessionId:"session-"+(i%4821)}));
    fixtures.set("@/lib/db",{prisma:{user:{count:async()=>120},pageView:{
      findMany:async()=>visits,
      groupBy:async({by}:{by:string[]})=> by[0]==="sessionId"? Array.from({length:4821},(_,i)=>({sessionId:"session-"+i})) : by[0]==="path"? ["/signup","/","/login","/start-membership","/lavoro","/verify-email","/lavoro/annuncio-di-esempio-lungo","/dashboard","/offerte","/contatti","/privacy","/chi-siamo"].map((path,i)=>({path,_count:{_all:180-i*13}})) :
        by[0]==="referrer"? ["google.example","search.example","community.example","catalogue.example","news.example","partner.example","referrals.example","help.example"].map((domain,i)=>({referrer:"https://"+domain,_count:{_all:220-i*27}})) :
        by[0]==="country"? countries.map(row=>({country:row.country,_count:{_all:row.count}})) : [],
    }}});
    // Real client controls; the unchanged WebGL renderer is mocked only in this isolated browser.
    fixtures.set("@/components/admin-traffic-map",{AdminTrafficMap:()=>h("div",{id:"traffic-client-root"})});
    const { AdminTraffic } = moduleAt(resolve("src/components/admin-traffic.tsx"));
    await renderAdminRoute("traffic",()=>AdminTraffic({days:7}));
    const trafficClient=await build({stdin:{contents:`import React from "react";import {createRoot} from "react-dom/client";
import {AdminTrafficMap} from "./src/components/admin-traffic-map";
createRoot(document.getElementById("traffic-client-root")).render(<AdminTrafficMap rows={${JSON.stringify(countries)}} regions={[{key:"lombardia",name:"Lombardia",lat:45.47,lng:9.19,count:81,topCities:["Milano (50)","Bergamo (31)"]}]} regionsUnresolved={4} days={7} />);`,
      resolveDir:process.cwd(),loader:"tsx"},bundle:true,jsx:"automatic",write:false,
      plugins:[{name:"fixture-map",setup(build){
        build.onResolve({filter:/^next\/dynamic$/},()=>({path:"next-dynamic",namespace:"fixture-map"}));
        build.onLoad({filter:/.*/,namespace:"fixture-map"},()=>({contents:'import React from "react"; export default () => () => React.createElement("span",{style:{padding:16,display:"block"}},"Globo WebGL isolato nel test");',resolveDir:process.cwd()}));
      }}]});
    // Fixtures never contact FlagCDN. Local image responses verify the expected
    // country codes and the missing-image fallback without third-party traffic.
    await page.route("https://flagcdn.com/*.svg", async route=>{
      const iso = new URL(route.request().url()).pathname.slice(1,-4);
      if(iso==="nz") return route.fulfill({status:404,body:"fixture failure"});
      return route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="23" height="16"><rect width="23" height="16" fill="#148c56"/></svg>'});
    });
    await page.addScriptTag({content:trafficClient.outputFiles![0].text});
    const countryTable=page.getByRole("table",{name:"Visite per paese"});
    await countryTable.waitFor();
    await page.getByRole("region",{name:"Globo delle visite"}).waitFor();
    assert.equal(await page.getByRole("button",{name:"Mappa",exact:true}).getAttribute("aria-pressed"),"true");
    for(const [width,height] of [[1366,768],[1024,768],[390,844],[320,720]]){
      await page.setViewportSize({width,height});
      await painted();
      assert.equal(await page.locator(".adm-revenue-kpis .peak-kpi-card").count(),4);
      const globe=await page.getByRole("region",{name:"Globo delle visite"}).boundingBox();
      const list=await countryTable.boundingBox();
      assert.ok(globe && list && (width>=760 ? globe.x>=list.x+list.width : globe.y+globe.height<=list.y+1));
      assert.ok(globe.height <= (width>=760 ? 311 : 211));
      assert.equal(await page.locator(".adm-traffic-ranking-row:visible").count(),8);
      assert.equal(await page.getByRole("combobox",{name:"Periodo"}).count(),1);
      assert.equal(await page.getByRole("link",{name:"Esporta CSV"}).getAttribute("href"),"/api/admin/traffic-export?range=7");
      assert.equal(await countryTable.getByRole("rowheader",{name:"Regno Unito",exact:false}).count(),1);
      assert.ok(await countryTable.evaluate(e=>Array.from(e.querySelectorAll("tbody th")).every(cell=>cell.scrollWidth<=cell.clientWidth+1)));
      assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),`Traffico ${width}: no horizontal overflow`);
      if(width>=1366) assert.ok(await page.locator(".adm-traffic-workspace").evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),"Traffic tables and collapsed rankings fit the first view");
      if(process.env.SYSTEM_PREVIEW && [1366,390].includes(width)) await page.screenshot({path:join(process.env.SYSTEM_PREVIEW,`Traffico-${width}.png`)});
    }
    await page.getByRole("button",{name:"Pagina successiva",exact:true}).click();
    assert.equal(await countryTable.getByRole("rowheader",{name:"Nuova Zelanda",exact:false}).count(),1);
    const missingFlag=countryTable.getByRole("rowheader",{name:/Nuova Zelanda/}).locator("img");
    assert.equal(await missingFlag.getAttribute("src"),"https://flagcdn.com/nz.svg");
    await missingFlag.waitFor({state:"hidden"});
    assert.equal(await missingFlag.evaluate(el=>el.hidden),true);
    assert.equal(await countryTable.getByRole("rowheader",{name:/Nuova Zelanda/}).locator(".traffic-country-flag").textContent(),"NZ");
    await page.getByRole("button",{name:"Regioni IT",exact:true}).click();
    await page.getByRole("table",{name:"Visite dall’Italia per regione"}).getByRole("rowheader",{name:/Lombardia/}).waitFor();
    await page.getByRole("button",{name:"Mappa",exact:true}).click();
    await page.getByText("Globo WebGL isolato nel test").waitFor();
    await page.getByRole("button",{name:"Paesi",exact:true}).click();
    await countryTable.getByRole("rowheader",{name:/Italia/}).waitFor();
    const italy=countryTable.getByRole("rowheader",{name:"Italia",exact:true}).locator("img");
    assert.equal(await italy.getAttribute("src"),"https://flagcdn.com/it.svg");
    await page.waitForFunction(()=>document.querySelector<HTMLImageElement>('.traffic-country-flag img[src="https://flagcdn.com/it.svg"]')?.naturalWidth===23);
    assert.equal(await page.getByRole("region",{name:"Globo delle visite"}).count(),0);
    const ranks=page.getByRole("region",{name:"Pagine più viste"});
    await ranks.getByText("Mostra tutte (12)",{exact:true}).click();
    await ranks.getByText("/chi-siamo",{exact:true}).waitFor();
    console.log("PASS Traffic: one range selector, full named countries, region and map navigation, all rankings reachable, CSV retained.");
    fixtures.set("@/lib/db",{prisma:{userAnswer:{groupBy:async()=>[]},application:{
      count:async()=>0,findMany:async({where}:{where:{status?:string}})=>where.status==="failed"?[]:[
        {createdAt:now,status:"success",portal:"greenhouse",submitConfirmation:"DETECTED_OK",errorMessage:null,canaryLog:null},
        {createdAt:now,status:"success",portal:"lever",submitConfirmation:null,errorMessage:null,canaryLog:null},
      ],
    }}});
    fixtures.set("@/lib/test-accounts",{testAccountUserIds:async()=>[]});
    fixtures.set(resolve("src/app/(app)/admin/_retry-captcha-button.tsx"),{RetryCaptchaButton:()=>h("button",{type:"button"},"Controllo azione · fixture")});
    const Delivery=moduleAt(resolve("src/app/(app)/admin/delivery/page.tsx")).default;
    await renderAdminRoute("delivery",Delivery);
    for(const [width,height] of [[1366,768],[390,844],[320,720]]){
      await page.setViewportSize({width,height});
      await painted();
      assert.equal(await page.locator(".adm-revenue-kpis .peak-kpi-card").count(),4);
      assert.equal(await page.locator(".adm-delivery-funnel-value").count(),4);
      assert.equal(await page.locator(".adm-delivery-portal-row").count(),2);
      assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),`Consegna ${width}: no horizontal overflow`);
      if(width>=1366) assert.ok(await page.locator(".adm-delivery-grid").last().evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),"Delivery summary and trend fit 768px");
    }
    const fakeJob = { title:"Ruolo esempio", company:"Azienda esempio", source:"greenhouse", location:"Milano", cachedAt:now, postedAt:now };
    fixtures.set("@/lib/db",{prisma:{
      job:{count:async()=>14,findMany:async()=>[fakeJob],findFirst:async()=>fakeJob,groupBy:async()=>[{source:"greenhouse",_count:{_all:14}}]},
      userPreferences:{count:async()=>5},application:{count:async()=>2,findMany:async()=>[{createdAt:now,status:"success",portal:"greenhouse"}]},
    }});
    for(const [path,name] of [["admin-sync-button","AdminSyncButton"],["admin-retry-credit-button","AdminRetryCreditButton"],["admin-autoapply-button","AdminAutoApplyButton"],["admin-upgrade-nudges-button","AdminUpgradeNudgesButton"],["admin-reparse-cv-button","AdminReparseCvButton"]]) fixtures.set(`@/components/${path}`,{[name]:()=>h("button",{type:"button"},"Controllo · fixture")});
    fixtures.set(resolve("src/app/(app)/admin/_client-buttons.tsx"),{SyncJobsButton:({label}:{label:string})=>h("button",{type:"button"},label),CopyTargetButton:()=>null});
    const Jobs=moduleAt(resolve("src/app/(app)/admin/jobs/page.tsx")).default;
    await renderAdminRoute("jobs",Jobs);
    for(const [width,height] of [[1366,768],[390,844],[320,720]]){
      await page.setViewportSize({width,height});
      await painted();
      assert.equal(await page.locator(".adm-overview-kpis .peak-kpi-card").count(),5);
      assert.equal(await page.locator(".adm-tr.adm-jobs-sources").count(),8);
      assert.equal(await page.locator(".adm-tr.adm-jobs-recent").count(),1);
      assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),`Job pool ${width}: no horizontal overflow`);
      if(width>=1366) assert.ok(await page.locator(".adm-tr.adm-jobs-sources").last().evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),"Job pool discovery trend and sources fit the first view");
    }
    fixtures.set("@/lib/db",{prisma:new Proxy({}, {get:()=>({count:async()=>4,findMany:async()=>[{createdAt:now,status:"success",canaryLog:null}]})})});
    for(const [path,name] of [["admin-test-apply","AdminTestApply"],["admin-nudges","AdminNudges"],["admin-checkout-feedback","AdminCheckoutFeedback"],["admin-popups","AdminPopups"],["admin-assistant","AdminAssistant"]])fixtures.set(`@/components/${path}`,{[name]:()=>h("button",{type:"button"},"Controllo · fixture")});
    const Automation=moduleAt(resolve("src/app/(app)/admin/automation/page.tsx")).default;
    await renderAdminRoute("automation",Automation);
    await page.addStyleTag({content:readFileSync("src/app/(app)/admin/automation/automation.css","utf8")});
    for(const [width,height] of [[1366,768],[390,844],[320,720]]){
      await page.setViewportSize({width,height});
      await painted();
      assert.equal(await page.locator(".adm-automation-kpis .peak-kpi-card").count(),4);
      assert.equal(await page.locator(".adm-automation-card").count(),8);
      assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),`Automazione ${width}: no horizontal overflow`);
      if(width>=1366) assert.ok(await page.getByRole("region",{name:"Azioni operative"}).evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),"Automation primary card headers and synthetic control surfaces fit the first view");
    }
    fixtures.set("@/lib/reliability-metrics",{loadReliabilityMetrics:async()=>({
      delivery:{confirmedRate:.50,unverifiedRate:.2,failedRate:.3,byStatus:{confirmed_submitted:10,submitted_unverified:4,failed:6,needs_manual:1},outcomes:20,created:21,
        byChannel:[["email_recruiter",{confirmed:3,unverified:2,failed:1}],["portal_greenhouse",{confirmed:7,unverified:2,failed:5}]],
        failureReasons:[["motivo_diagnostico_di_esempio_con_etichetta_lunga",6]],manualReasons:[["completamento manuale",1]]},
      cohort:{signups:35}, activation:{rate:.2,activated:7},timeToFirstUseful:{medianHours:11,users:10,medianHoursToFirstPrepared:6},
      retention:{d7:{rate:.55,eligible:10},d30:{rate:.31,eligible:4}},
      monetization:{paidConversionRate:.1,cohortPaid:4,payingNow:10,cancellations:0,pendingCancellation:1},
      aiCost:{estimatedUsdPerCompleted:null,available:true,calls:0},
      outcomes:{sent:10,replied:3,replyRate:.3,interviews:1},
    })});
    const Reliability=moduleAt(resolve("src/app/(app)/admin/reliability/page.tsx")).default;
    await renderAdminRoute("reliability",Reliability);
    for(const [width,height] of [[1366,768],[390,844],[320,720]]){
      await page.setViewportSize({width,height});
      await painted();
      assert.equal(await page.locator(".adm-reliability-page .peak-kpi-card").count(),8);
      assert.equal(await page.locator(".adm-reliability-reports .adm-card").count(),4);
      assert.equal(await page.getByRole("link",{name:"30g"}).getAttribute("aria-current"),"page");
      assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),`Affidabilità ${width}: no horizontal overflow`);
      if(width>=1366) assert.ok(await page.locator(".adm-reliability-reports").evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),"Reliability representative panels fit with both KPI rows");
    }
    const System=moduleAt(resolve("src/app/(app)/admin/system/page.tsx")).default;
    assert.throws(()=>System(), /Fixture redirect: \/admin\/jobs/);
    fixtures.set("@/lib/db-diagnostics",{getDbDiagnostics:async()=>({
      sameDatabase:false,
      database:{target:{label:"DATABASE_URL",host:"database-fixture.example.invalid",sourcePresent:true},ok:true,users:[],googleAccounts:[],totals:{count:"48",max:null}},
      direct:{target:{label:"DIRECT_URL",host:null,sourcePresent:false},ok:false,error:"not_configured"}
    })});
    const DbHealth=moduleAt(resolve("src/app/(app)/admin/db-health/page.tsx")).default;
    await renderAdminRoute("db-health",DbHealth);
    for(const [width,height] of [[1366,768],[390,844],[320,720]]){
      await page.setViewportSize({width,height});
      await painted();
      assert.equal(await page.locator(".adm-db-checks .peak-kpi-card").count(),3);
      assert.deepEqual(await page.locator(".adm-db-checks .peak-kpi-value").allTextContents(),["Operativo","Non configurato","Non confermati"]);
      assert.equal(await page.locator(".adm-db-json, .adm-page pre").count(),0,"No raw database report is serialized into the admin UI");
      assert.doesNotMatch(await page.locator(".adm-page").innerText(),/database-fixture\.example\.invalid|googleAccounts|sourcePresent/);
      assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),`DB health ${width}: no horizontal overflow`);
      if(width>=1366) assert.ok(await page.locator(".adm-db-checks").evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),"Database summary fits with warnings and title");
    }
    fixtures.set("@/lib/release-email-canary",{RELEASE_CANARY:{replyTo:"fixture-long-diagnostic-destination@example.invalid"}});
    const EmailTest=moduleAt(resolve("src/app/(app)/admin/email-test/page.tsx")).default;
    await renderAdminRoute("email-test",EmailTest);
    for(const [width,height] of [[1366,768],[390,844],[320,720]]){
      await page.setViewportSize({width,height});
      await painted();
      assert.equal(await page.getByLabel("Destination").getAttribute("readonly"),"");
      assert.equal(await page.getByRole("button",{name:"Send one test email"}).count(),1);
      assert.equal(await page.getByRole("button",{name:"Check status"}).count(),1);
      assert.equal(await page.getByRole("button",{name:"Check receiving key"}).count(),1);
      assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),`Email test ${width}: no horizontal overflow`);
      assert.ok(await page.locator(".adm-diagnostic-page").evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),"Email controls accessible without scroll");
    }
    fixtures.set("@/lib/ats-test-capability",{
      parseAtsTestDestinations:()=>[{host:"fixture.example.invalid",slug:"synthetic",url:"https://fixture.example.invalid/o/synthetic"}],
      atsTestRealSubmitEnabled:()=>false,atsTestCandidateEmailState:()=>({configured:false,masked:null,reason:"unset"}),
    });
    const AtsTest=moduleAt(resolve("src/app/(app)/admin/ats-test/page.tsx")).default;
    await renderAdminRoute("ats-test",AtsTest);
    for(const [width,height] of [[1366,768],[390,844],[320,720]]){
      await page.setViewportSize({width,height});
      await painted();
      assert.equal(await page.getByLabel("Allowlisted destination").getAttribute("readonly"),"");
      assert.equal(await page.getByRole("button",{name:"Dry run (no submission)"}).isEnabled(),true);
      assert.equal(await page.getByRole("button",{name:"Real submit (one-time)"}).isDisabled(),true);
      assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),`ATS test ${width}: no horizontal overflow`);
      assert.ok(await page.locator(".adm-diagnostic-page").evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),"ATS diagnostic controls fit without scroll");
    }
    const CustomerRollout=moduleAt(resolve("src/app/(app)/admin/customer-rollout/page.tsx")).default;
    await renderAdminRoute("customer-rollout",()=>h(CustomerRollout));
    for(const [width,height] of [[1366,768],[390,844],[320,720]]){
      await page.setViewportSize({width,height});
      await painted();
      assert.equal(await page.getByRole("button",{name:"Read current status"}).isEnabled(),true);
      assert.equal(await page.getByRole("button",{name:"Stop this batch"}).isDisabled(),true);
      assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),`Rollout ${width}: no horizontal overflow`);
      assert.ok(await page.locator(".adm-diagnostic-page").evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),"Rollout warnings and controls fit without scroll");
    }
    const Ordinary=moduleAt(resolve("src/app/(app)/admin/ordinary-validation/page.tsx")).default;
    await renderAdminRoute("ordinary-validation",Ordinary);
    for(const [width,height] of [[1366,768],[390,844],[320,720]]){
      await page.setViewportSize({width,height});
      await painted();
      assert.equal(await page.getByRole("button",{name:"Refresh status — read only"}).isEnabled(),true);
      assert.equal(await page.getByRole("button",{name:/Prepare fixture/}).isDisabled(),true);
      assert.equal(await page.getByRole("button",{name:/Submit once through ordinary worker/}).isDisabled(),true);
      assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),`Ordinary fixture ${width}: no horizontal overflow`);
      if(width>=1366) assert.ok(await page.getByRole("button",{name:/Prepare fixture/}).evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),"Ordinary prep and warnings fit first desktop view");
    }
    fixtures.set("@/lib/ordinary-main-validation-scope",{MAIN_VALIDATION_USER:"fixture-approved-owner",MAIN_VALIDATION_EMAIL:"fixture@example.invalid"});
    let ownerFixture={id:"wrong-owner",email:"fixture@example.invalid"};
    fixtures.set("@/lib/session",{getCurrentUser:async()=>ownerFixture});
    const OrdinaryMain=moduleAt(resolve("src/app/(app)/admin/ordinary-validation/main/page.tsx")).default;
    await assert.rejects(()=>OrdinaryMain(),/Fixture route denied/);
    ownerFixture={id:"fixture-approved-owner",email:"fixture@example.invalid"};
    await renderAdminRoute("ordinary-validation/main",OrdinaryMain);
    for(const [width,height] of [[1366,768],[390,844],[320,720]]){
      await page.setViewportSize({width,height});
      await painted();
      assert.equal(await page.getByRole("button",{name:"Read current status — no changes"}).isEnabled(),true);
      assert.equal(await page.getByRole("button",{name:/Prepare one application/}).isDisabled(),true);
      assert.equal(await page.getByRole("button",{name:"Submit once"}).isDisabled(),true);
      assert.ok(await page.locator(".adm-content").evaluate(el=>el.scrollWidth===el.clientWidth),`Ordinary owner ${width}: no horizontal overflow`);
      if(width>=1366) assert.ok(await page.getByRole("button",{name:/Prepare one application/}).evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),"Owner prep and warnings fit first desktop view");
    }
    for (const route of ["assistant","nudges","popups","test"]) {
      const Legacy = moduleAt(resolve(`src/app/(app)/admin/${route}/page.tsx`)).default;
      assert.throws(()=>Legacy(), /Fixture redirect: \/admin\/automation/);
    }
    if(process.env.SYSTEM_PREVIEW){
      fixturePath="/admin/users";
      fixtures.set("@/lib/session",{getCurrentUser:async()=>({id:"synthetic",name:"Sofia Marini",email:"sofia@example.invalid"})});
      fixtures.set("@/lib/admin",{isAdmin:()=>true,isTestAccount:()=>false});
      const names=["Marta Riva","Luca Villa","Elena Greco","Marco Leoni","Anna Sarti","Paolo Neri"];
      const users=Array.from({length:14},(_,index)=>({id:`synthetic-user-${index}`,email:`utente${index+1}@example.invalid`,name:names[index%names.length],
        tier:index%3===0?"pro_plus":"pro",emailVerified:now,createdAt:new Date(+now-index*12*3600_000),lastLoginAt:now,onboardedAt:now,
        subscriptionStatus:"active",signupUtmSource:index%2===0?"Google":"Diretto",_count:{applications:index*2+4,cvDocuments:1},
        preferences:{dailyCap:1,matchMin:70,autoApplyMode:"hybrid"},cvProfile:null,
      }));
      fixtures.set("@/lib/db",{prisma:{user:{findMany:async()=>users,count:async()=>users.length},application:{findMany:async()=>[],groupBy:async()=>[]}}});
      fixtures.set("@/lib/auto-apply-selection",{autoApplySelectionIssues:()=>[],currentPaidPlanWhere:()=>({}),isCurrentPaidPlan:()=>true});
      fixtures.set("@/lib/admin-billing-readiness",{adminBillingReadiness:()=>({tone:"good",label:"Attivo",title:"Attivo"})});
      fixtures.set("@/components/admin-repair-applications",{AdminRepairApplications:()=>null});
      fixtures.set("@/components/admin-bell",{AdminBell:()=>null});
      fixtures.set(resolve("src/app/(app)/admin/users/_user-actions.tsx"),{UserActions:()=>null});
      const AdminUsers=moduleAt(resolve("src/app/(app)/admin/users/page.tsx")).default;
      fixtures.set("@/components/admin-topbar",{AdminTopbar:moduleAt(resolve("src/components/admin-topbar.tsx")).AdminTopbar});
      // AdminLayout resolves this import at module load; build the real new top bar and use the exact admin layout styles.
      const topbar=fixtures.get("@/components/admin-topbar") as {AdminTopbar:React.ComponentType<{userName:string;email?:string}>};
      const markup=renderToStaticMarkup(h(AppShell,{sidebarProps:{userName:"Sofia Marini",userPlan:"Pro",isAdmin:true}},
        h("div",{className:"adm-root"},h(topbar.AdminTopbar,{userName:"Sofia Marini",email:"sofia@example.invalid"}),
          h("div",{className:"adm-content"},await AdminUsers({searchParams:Promise.resolve({})})))));
      const layoutStyle=readFileSync("src/app/(app)/admin/layout.tsx","utf8").match(/<style>\{`([\s\S]*?)`\}<\/style>/)?.[1];
      assert.ok(layoutStyle);
      const tableStyle=readFileSync("src/app/(app)/admin/users/users-layout.css","utf8");
      await page.setContent(`<!doctype html><html data-theme="dark"><meta charset="utf-8"><style>${compiledCss}${fixtureCss}${layoutStyle}${densityCss}${tableStyle}</style><body>${markup}<span data-fixture-label>DATI DI ESEMPIO</span></body></html>`);
      for(const [width,height] of [[1366,768],[390,844]]){
        await page.setViewportSize({width,height});
        await painted();
        assert.equal(await page.locator(".adm-users-row").count(),14);
        assert.equal(await page.getByRole("searchbox",{name:"Cerca utenti, email o codice"}).isVisible(),true);
        assert.ok(await page.locator(".lavorai-main").evaluate(el=>el.scrollWidth<=el.clientWidth+1), "Users does not overflow the outer workspace");
        await page.screenshot({path:join(process.env.SYSTEM_PREVIEW,`Utenti-${width}.png`)});
      }
    }
    console.log("PASS dashboard browser fixture: compact mobile top, KPIs early, clear bottom nav, readable CV modal");
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
