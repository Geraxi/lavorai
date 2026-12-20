/** Synthetic UI only: production and all external network requests are blocked. */
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import chromiumPackage from '@sparticuz/chromium';
const out = resolve(process.env.INBOX_SCREENSHOTS || 'output/playwright/inbox'); await mkdir(out, { recursive: true });
const stubs = {
  'next/navigation': `const router={refresh(){window.__refreshes++}}; const params=new URLSearchParams(location.search); export const useRouter=()=>router; export const useSearchParams=()=>params; export const usePathname=()=>'/inbox';`,
  'next/link': `import React from 'react'; export default function Link({prefetch,...props}){return React.createElement('a',props)}`,
  'next-auth/react': `export const signOut=()=>{};`,
  '@/components/gmail-connect-modal': `export const GmailConnectModal=()=>null;`,
};
const entry = `
import React from 'react'; import {createRoot} from 'react-dom/client';
import {NextIntlClientProvider} from 'next-intl'; import {SWRConfig} from 'swr';
import {AppShell} from './src/components/design/app-shell'; import {AppTopbar} from './src/components/design/topbar'; import {GmailInboxView} from './src/components/gmail-inbox-view';
import {AdminAssistant} from './src/components/admin-assistant';
import {InboxSummary} from './src/app/(app)/inbox/inbox-summary';
import './src/app/(app)/inbox/inbox.css';
import './src/components/ui-premium/peak-kpi.css';
import it from './messages/it.json'; import en from './messages/en.json';
const locale = new URLSearchParams(location.search).get('locale') || 'it';
const base={source:'application_reply',from:'Sara Bianchi <sara@example.test>',subject:'Disponibilità per un colloquio · Senior Frontend Engineer',snippet:'Ci piacerebbe conoscerti. Sei disponibile per una breve call questa settimana?',bodyText:'Ciao Sofia,\\n\\nAbbiamo esaminato il tuo portfolio e la candidatura per il ruolo di Senior Frontend Engineer. Ci ha colpito la tua esperienza con React e design system.\\n\\nSei disponibile per una call conoscitiva di 30 minuti questa settimana?\\n\\nGrazie,\\nSara',date:'2026-10-15T10:30:00Z',kind:'colloquio',label:'Possible interview',read:null,applicationId:'fixture-app',applicationStatus:null,company:'Example Studio',jobTitle:'Senior Frontend Engineer',jobRelated:true,location:'Milano · Italia',remote:true,salaryMin:60000,salaryMax:80000};
const names=['Marco Rossi','Elena Conti','Julian Martin','Chiara Verdi'];
const companies=['Sample Labs','Demo Cloud','Example Works','Sample Design'];
const messages=[{...base,id:'application_reply:first'},...Array.from({length:54},(_,i)=>({...base,id:'application_reply:fixture-'+i,applicationId:'fixture-app-'+i,from:names[i%4]+' <recruiter'+i+'@example.test>',company:companies[i%4],date:new Date(Date.parse('2026-10-14T10:00:00Z')-i*3600000).toISOString(),kind:i%3===0?'colloquio':'risposta',subject:['Aggiornamento sulla tua candidatura','Un primo incontro con il team','La tua esperienza con React','Informazioni sul ruolo'][i%4]})),{...base,id:'gmail:fixture',source:'gmail',gmailMessageId:'fixture-gmail',applicationId:'gmail-app',subject:'Gmail original fixture',date:'2026-09-10T10:00:00Z'}];
messages[1]={...messages[1],subject:'Einladung zum Gespräch',bodyText:'Guten Tag! Haben Sie am Donnerstag um 14 Uhr Zeit?'};
const outgoing=[{id:'00000000-0000-4000-8000-000000000099',parentReplyId:'application_reply:first',applicationId:'fixture-app',bodyText:'Ciao Sara, grazie per avermi contattato. Sono disponibile giovedì mattina o venerdì pomeriggio. Possiamo organizzare una call conoscitiva.\\n\\nA presto,\\nAlex',recipient:'sara@example.test',subject:'Re: Disponibilità per un colloquio',status:'delivered',failureCode:null,date:'2026-10-15T10:36:00Z',updatedAt:'2026-10-15T10:37:00Z'}];
outgoing.push({...outgoing[0],id:'00000000-0000-4000-8000-000000000100',parentReplyId:'application_reply:unavailable',applicationId:'orphan-app',recipient:'former-contact@example.test',subject:'Risposta senza originale',bodyText:'Il messaggio già inviato resta leggibile anche senza l’originale. '.repeat(60),date:'2026-10-14T08:00:00Z'});
window.__requests=[];window.__refreshes=0;window.__replyMode='quota';
window.fetch=async(url,options={})=>{
 window.__requests.push({url:String(url),method:options.method||'GET',body:options.body});
 if(String(url).startsWith('/api/inbox/replies')){
  if(!options.method)return Response.json({recipient:'sara@example.test',subject:'Re: Interview'});
  const input=JSON.parse(options.body);
  if(input.action==='send'&&window.__replyMode==='quota')return Response.json({error:'email_quota_reached'},{status:429});
  return Response.json({reply:{id:input.id,parentReplyId:input.parentId,applicationId:'fixture-app',bodyText:input.body,recipient:'sara@example.test',subject:'Re: Interview',status:input.action==='draft'?'draft':'accepted',failureCode:null,date:new Date().toISOString(),updatedAt:new Date().toISOString()}});
 }
 if(String(url)==='/api/inbox/attention')return Response.json({state:{read:true}});
 return Response.json({applications:56,inbox:3,matches:12,questions:0});
};
function Preview(){const[rows,setRows]=React.useState(messages);window.__long=()=>setRows([{...base,id:'application_reply:long',bodyText:('Long untrusted message <img src="https://tracker.invalid/pixel"><script>alert(1)</script> '+ 'https://evil.invalid ').repeat(1000)},...messages]);window.__empty=()=>setRows([]);window.__restore=()=>setRows(messages);window.__remove=id=>setRows(previous=>previous.filter(row=>row.id!==id));return <GmailInboxView messages={rows} outgoing={outgoing} ownerId="fixture-owner" gmailConnected={true} userEmail="alex@example.test" locale={locale}/>;}
createRoot(document.getElementById('root')).render(<NextIntlClientProvider locale={locale} messages={locale==='it'?it:en}><SWRConfig value={{provider:()=>new Map(),dedupingInterval:999999}}><AppShell sidePanel={<AdminAssistant />} sidebarProps={{userName:'Sofia Marini',userPlan:'Pro',isAdmin:true}}><AppTopbar title="Inbox" breadcrumb="Lavoro"/><div className="inbox-page"><InboxSummary label={locale==='it'?'Riepilogo inbox':'Inbox summary'} locale={locale} metrics={[
 {key:'replies',label:locale==='it'?'Risposte recruiter':'Recruiter replies',value:54,hint:locale==='it'?'candidature con almeno una risposta':'applications with at least one reply'},
 {key:'unread',label:locale==='it'?'Da leggere':'Unread',value:18,hint:locale==='it'?'messaggi di lavoro non ancora aperti':'job messages not opened yet'},
 {key:'drafts',label:locale==='it'?'Bozze':'Drafts',value:0,hint:locale==='it'?'risposte salvate, non inviate':'saved replies, not sent'}
]}/><Preview/></div></AppShell></SWRConfig></NextIntlClientProvider>);
`;
await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'tsx'},bundle:true,platform:'browser',format:'iife',jsx:'automatic',outfile:join(out,'preview.js'),plugins:[{name:'fixture-boundaries',setup(builder){builder.onResolve({filter:/.*/},args=>args.path in stubs?{path:args.path,namespace:'stub'}:undefined);builder.onLoad({filter:/.*/,namespace:'stub'},args=>({contents:stubs[args.path],loader:'tsx',resolveDir:process.cwd()}));}}]});
execFileSync(process.execPath,['node_modules/tailwindcss/lib/cli.js','-i','src/app/globals.css','-o',join(out,'global.css')],{stdio:'pipe'});
await writeFile(join(out,'index.html'),'<!doctype html><html lang="it" data-theme="dark"><head><style>:root{--font-inter:Arial,sans-serif;--font-sans:Arial,sans-serif}body{font-family:Arial,sans-serif}</style><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/global.css"><link rel="stylesheet" href="/preview.css"></head><body><div id="root"></div><script src="/preview.js"></script></body></html>');
const server=createServer(async(req,res)=>{const file=['/preview.js','/preview.css','/global.css'].includes(req.url)?req.url.slice(1):'index.html';res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(await readFile(join(out,file)));});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;
let browser;
try{
 chromiumPackage.setGraphicsMode=false;browser=await chromium.launch({executablePath:await chromiumPackage.executablePath(),args:chromiumPackage.args,headless:true});const page=await browser.newPage({viewport:{width:1440,height:900}});const errors=[],external=[];
 page.on('pageerror',err=>errors.push(err.message)); await page.route('**/*',route=>{if(!route.request().url().startsWith('http://127.0.0.1:'+port+'/')){external.push(route.request().url());return route.abort()}return route.continue()});
 await page.goto('http://127.0.0.1:'+port+'/inbox');await page.getByRole('textbox',{name:'Testo risposta'}).waitFor();
 await page.waitForFunction(()=>document.querySelector('.mail-recipient')?.textContent.includes('sara@example.test'));
 assert.equal(await page.locator('.mail-row').count(),20);
 assert.equal(await page.locator('select').count(),0);
 assert.equal(await page.locator('section.inbox-stats').count(),1);
 assert.deepEqual(await page.locator('.inbox-stats .peak-kpi-value').allTextContents(),['54','18','0']);
 assert.equal(await page.locator('.inbox-stats .peak-kpi-hint .sr-only').count(),3);
 assert.equal(await page.locator('.mail-preview').count(),0);
 assert.equal(await page.locator('.inbox-stats .peak-kpi-icon svg').count(),3);
 const metricColors=()=>page.locator('.inbox-stats .peak-kpi-card').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).backgroundColor));
 const darkMetricColors=await metricColors();assert.equal(new Set(darkMetricColors).size,1);
 assert.equal(await page.locator('.inbox-stats .peak-kpi-plot').count(),0);
 const icons=await page.locator('.inbox-stats .peak-kpi-icon').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).color));assert.equal(new Set(icons).size,3);
 assert.equal(await page.locator('.mail-letter').first().evaluate(n=>getComputedStyle(n).backgroundColor),'rgba(0, 0, 0, 0)');
 assert.equal(await page.locator('.mail-context').count(),0);
 const selected=await page.locator('.mail-row[aria-pressed="true"]').evaluate(n=>getComputedStyle(n).backgroundColor);
 const unread=await page.locator('.mail-row[data-unread=true]:not([aria-pressed=true])').first().evaluate(n=>({row:getComputedStyle(n).backgroundColor,dot:getComputedStyle(n,'::before').backgroundColor}));
 assert.notEqual(selected,unread.row);
 assert.notEqual(unread.dot,'rgba(0, 0, 0, 0)');
 assert.equal(await page.locator('.mail-inline-context.mail-context-job').isVisible(),false);
 assert.equal(await page.locator('.mail-inline-context.mail-context-job').count(),1);
 const details=page.locator('summary').filter({hasText:'Dettagli annuncio'});
 await details.focus();await page.keyboard.press('Enter');
 assert.match(await page.locator('.mail-inline-context').innerText(),/Milano[\s\S]*60.000[\s\S]*Da remoto/);
 await page.keyboard.press('Enter');
 const actions=page.locator('summary[aria-label="Azioni messaggio"]');
 await actions.click();assert.equal(await page.getByRole('button',{name:'Ricorda domani'}).isVisible(),true);
 await actions.click();assert.equal(await page.getByRole('button',{name:'Ricorda domani'}).isVisible(),false);
 assert.equal(await page.getByRole('link',{name:'Candidatura',exact:true}).count(),1);
 assert.equal(await page.getByRole('button',{name:'Sincronizza Gmail',exact:true}).isVisible(),true);
 assert.ok(await page.locator('.mail-reader').evaluate(el=>el.clientWidth/Math.max(1,el.parentElement.clientWidth)>.62),'The reader, not a third column, owns the space');
 const aiNav=page.getByRole('button',{name:'Apri assistente AI',exact:true});
 const panel=page.getByRole('complementary',{name:'Assistente AI'});
 const sendButton=page.getByRole('button',{name:'Invia risposta',exact:true});
 const inboxInput=page.getByRole('textbox',{name:'Testo risposta'});
 const expectSendNotCovered=()=>sendButton.evaluate(button=>{
   const rect=button.getBoundingClientRect();
   return rect.width>0 && rect.height>0 && button.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
 });
 assert.equal(await page.locator('.admin-ai-fab').count(),0);
 for(const [width,height] of [[1440,900],[1366,768],[1120,768]]){
   await page.setViewportSize({width,height});
   const rail=await aiNav.boundingBox();
   const main=await page.locator('.lavorai-main').boundingBox();
   assert.ok(rail&&main&&Math.abs(main.x+main.width-width)<2 && Math.abs(rail.x+rail.width-width)<2);
   const area=await page.evaluate(() => {
     const canvas=document.querySelector('.lavorai-main');
     const button=document.querySelector('.admin-ai-rail-trigger').getBoundingClientRect();
     const inbox=document.querySelector('.inbox-page').getBoundingClientRect();
     const x=button.x+button.width/2;
     const above=document.elementFromPoint(x,button.top-10);
     const below=document.elementFromPoint(x,button.bottom+10);
     return {above:canvas.contains(above),below:canvas.contains(below),clearance:button.left-inbox.right};
   });
   assert.ok(area.above&&area.below&&area.clearance>=0,'The page background reaches both sides of the tab, without any real content under it');
   assert.ok(rail.height>=150 && rail.width<rail.height/3,'The vertical tab follows the supplied reference');
   const label=aiNav.getByText('Assistente AI',{exact:true});
   assert.equal(await label.evaluate(el=>getComputedStyle(el).writingMode),'vertical-rl');
   assert.ok(Math.abs(rail.y+rail.height/2-height/2)<2,'AI control is centered vertically on the right edge');
   assert.ok(await expectSendNotCovered(),'The center rail must not cover Inbox Send');
 }
 await page.setViewportSize({width:1440,height:900});
 await page.screenshot({path:join(out,'inbox-ai-rail-centered.png'),fullPage:false});
 await inboxInput.fill('Bozza non inviata, deve rimanere nella Inbox.');
 await aiNav.focus();await page.keyboard.press('Enter');await panel.waitFor();
 await page.waitForFunction(()=>document.activeElement?.matches('#admin-ai-panel input'));
 const draftRects=await page.evaluate(()=>({main:document.querySelector('.lavorai-main').getBoundingClientRect().right,panel:document.querySelector('#admin-ai-panel').getBoundingClientRect().left}));
 assert.ok(draftRects.main<=draftRects.panel,'The panel never overlaps the Inbox');
 assert.ok(await expectSendNotCovered());
 assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),'No horizontal overflow with the assistant on desktop');
 await page.setViewportSize({width:1366,height:768});
 assert.ok(await expectSendNotCovered(),'A laptop keeps the composer clickable next to the open sidebar');
 assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),'The open sidebar fits on a laptop');
 await page.setViewportSize({width:1440,height:900});
 await page.screenshot({path:join(out,'inbox-ai-panel-desktop.png'),fullPage:false});
 await page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
 await page.waitForFunction(()=>document.activeElement?.matches('.admin-ai-rail-trigger'));
 assert.equal(await inboxInput.inputValue(),'Bozza non inviata, deve rimanere nella Inbox.');
 await inboxInput.fill('');
 await inboxInput.blur();
 const bounds=await page.evaluate(()=>({body:document.body.scrollHeight,width:document.body.scrollWidth,h:innerHeight,w:innerWidth}));assert.ok(bounds.body<=bounds.h+2,JSON.stringify(bounds));assert.ok(bounds.width<=bounds.w);
 await page.screenshot({path:join(out,'inbox-target-revised-1440.png'),fullPage:false});
 await page.setViewportSize({width:1366,height:768});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await page.screenshot({path:join(out,'inbox-target-revised-1366.png'),fullPage:false});
 assert.ok(await page.evaluate(()=>document.body.scrollHeight<=innerHeight+2));
 assert.ok(await page.locator('.inbox-stats').evaluate(el=>el.getBoundingClientRect().height<=110));
 assert.ok(await page.locator('.mail-compose-dock').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
 await page.evaluate(()=>document.documentElement.dataset.theme='light');
 const lightMetricColors=await metricColors();assert.equal(new Set(lightMetricColors).size,1);assert.notDeepEqual(lightMetricColors,darkMetricColors);
 await page.screenshot({path:join(out,'inbox-light-1366.png'),fullPage:false});
 await page.evaluate(()=>document.documentElement.dataset.theme='dark');
 await page.getByRole('button',{name:'Pagina successiva',exact:true}).focus();await page.keyboard.press('Enter');assert.match(await page.locator('.mail-pagination').innerText(),/21–40/);assert.equal(await page.locator('.mail-row').count(),20);await page.getByRole('button',{name:'Pagina precedente',exact:true}).click();
 await page.getByRole('textbox',{name:'Testo risposta'}).fill('Grazie Sara, giovedì mattina sono disponibile.');
 await page.getByRole('button',{name:'Invia risposta',exact:true}).click();await page.getByRole('status').filter({hasText:'Limite di invio'}).waitFor();assert.equal(await page.getByRole('textbox',{name:'Testo risposta'}).inputValue(),'Grazie Sara, giovedì mattina sono disponibile.');
 await page.screenshot({path:join(out,'inbox-quota-draft-preserved.png'),fullPage:false});
 const first=await page.evaluate(()=>JSON.parse(window.__requests.find(r=>r.url==='/api/inbox/replies'&&r.method==='POST').body));await page.evaluate(()=>window.__replyMode='accepted');
 await page.getByRole('button',{name:'Invia risposta',exact:true}).click();await page.getByRole('status').filter({hasText:'Inviata · consegna in attesa'}).waitFor();
 const last=await page.evaluate(()=>JSON.parse(window.__requests.filter(r=>r.url==='/api/inbox/replies'&&r.method==='POST').at(-1).body));assert.equal(first.id,last.id,'Same request identity after quota/network error');assert.ok(!('recipient'in last));
 await page.screenshot({path:join(out,'inbox-provider-accepted.png'),fullPage:false});
 await page.getByRole('textbox',{name:'Cerca nella inbox'}).fill('Gmail original fixture');await page.getByRole('link',{name:'Rispondi in Gmail'}).waitFor();assert.equal(await page.getByRole('textbox',{name:'Testo risposta'}).count(),0);assert.ok((await page.getByRole('link',{name:'Rispondi in Gmail'}).getAttribute('href')).includes('fixture-gmail'));
 await page.getByRole('textbox',{name:'Cerca nella inbox'}).fill('Einladung zum Gespräch');
 const inbound=page.locator('.mail-letter');
 const original='Guten Tag! Haben Sie am Donnerstag um 14 Uhr Zeit?';
 assert.equal(await inbound.getByTestId('message-body').textContent(),original);
 await page.evaluate(()=>{
  window.__translationCalls=[];
  Object.defineProperty(window,'Translator',{configurable:true,value:{
   async create({sourceLanguage,targetLanguage}){
    window.__translationCalls.push([sourceLanguage,targetLanguage]);
    return {
     async translate(text){
      window.__translationCalls.push(text);
      return text.startsWith('Einladung')?'Invito al colloquio':'Buongiorno! Ha tempo giovedì alle 14?';
     },
     destroy(){window.__translationCalls.push('destroy')},
    };
   },
  }});
 });
 assert.deepEqual(await page.evaluate(()=>window.__translationCalls),[],'Never translate without a click');
 const fetchCount=await page.evaluate(()=>window.__requests.length);
 await inbound.getByRole('button',{name:'Traduci dal tedesco'}).click();
 await inbound.getByRole('status').filter({hasText:'Traduzione automatica'}).waitFor();
 assert.equal(await inbound.getByTestId('message-body').textContent(),'Buongiorno! Ha tempo giovedì alle 14?');
 assert.match(await inbound.innerText(),/Invito al colloquio/);
 assert.deepEqual(await page.evaluate(()=>window.__translationCalls),[['de','it'],original,'Einladung zum Gespräch','destroy']);
 await inbound.getByRole('button',{name:'Mostra originale'}).click();
 assert.equal(await inbound.getByTestId('message-body').textContent(),original);
 await page.evaluate(()=>{
  Object.defineProperty(window,'Translator',{value:undefined});
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{async writeText(text){window.__copiedText=text}}});
 });
 // Switching threads remounts the message. No browser translation API is available now.
 await page.getByRole('textbox',{name:'Cerca nella inbox'}).fill('Gmail original fixture');
 await page.getByRole('link',{name:'Rispondi in Gmail'}).waitFor();
 await page.getByRole('textbox',{name:'Cerca nella inbox'}).fill('Einladung zum Gespräch');
 await inbound.getByRole('button',{name:'Traduci dal tedesco'}).click();
 await inbound.getByRole('status').filter({hasText:'Questo browser non può tradurre'}).waitFor();
 await inbound.getByRole('button',{name:'Copia originale'}).click();
 await inbound.getByRole('status').filter({hasText:'Originale copiato.'}).waitFor();
 assert.equal(await page.evaluate(()=>window.__copiedText),'Einladung zum Gespräch\n\n'+original);
 assert.equal(await inbound.getByTestId('message-body').textContent(),original);
 assert.ok((await page.evaluate((n)=>window.__requests.slice(n),fetchCount)).every(({url,method})=>method==='GET'&&url.startsWith('/api/inbox/replies')));
 await page.getByRole('textbox',{name:'Cerca nella inbox'}).fill('no match');await page.getByText('Nessun messaggio trovato').waitFor();
 await page.getByRole('textbox',{name:'Cerca nella inbox'}).fill('');await page.evaluate(()=>window.__long());
 await page.locator('.mail-row').first().click();assert.equal(await page.locator('[data-testid="message-body"] img,[data-testid="message-body"] script').count(),0);assert.ok(await page.evaluate(()=>document.body.scrollHeight<=innerHeight+2));assert.ok(await page.locator('.mail-conversation').evaluate(el=>el.scrollHeight>el.clientHeight));
 await page.locator('.mail-conversation').focus();
 await page.keyboard.press('PageDown');
 await page.waitForFunction(()=>document.querySelector('.mail-conversation').scrollTop > 0);
 await page.screenshot({path:join(out,'inbox-long-message.png'),fullPage:false});
 await page.goto('http://127.0.0.1:'+port+'/inbox?locale=en');await page.setViewportSize({width:390,height:844});await page.locator('.mail-row').first().waitFor();await page.screenshot({path:join(out,'inbox-mobile-list.png'),fullPage:false});
 assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));await page.locator('.mail-row').first().click();await page.getByRole('textbox',{name:'Reply message'}).waitFor();await page.screenshot({path:join(out,'inbox-mobile-conversation.png'),fullPage:false});assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
 await page.getByRole('button',{name:'Back to messages'}).click();await page.locator('.mail-row').first().waitFor();
 await page.getByRole('textbox',{name:'Search inbox'}).fill('Einladung zum Gespräch');await page.locator('.mail-row').first().click();
 await page.evaluate(()=>{
  window.__englishAttempts=[];
  Object.defineProperty(window,'Translator',{configurable:true,value:{async create({sourceLanguage,targetLanguage}){
   window.__englishAttempts.push([sourceLanguage,targetLanguage]);
   if(window.__englishAttempts.length===1)throw new Error('Fixture: language pack unavailable');
   return {async translate(text){return text.startsWith('Einladung')?'Interview invitation':'Hello! Are you free on Thursday at 2 PM?'},destroy(){}};
  }}});
 });
 await inbound.getByRole('button',{name:'Translate from German'}).click();
 await inbound.getByRole('status').filter({hasText:'On-device translation didn’t finish'}).waitFor();
 assert.equal(await inbound.getByTestId('message-body').textContent(),original);
 await inbound.getByRole('button',{name:'Translate from German'}).click();
 await inbound.getByRole('status').filter({hasText:'Automatic translation'}).waitFor();
 assert.equal(await inbound.getByTestId('message-body').textContent(),'Hello! Are you free on Thursday at 2 PM?');
 assert.deepEqual(await page.evaluate(()=>window.__englishAttempts),[['de','en'],['de','en']]);
 await inbound.getByRole('button',{name:'Show original'}).click();
 assert.equal(await inbound.getByTestId('message-body').textContent(),original);
 assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);console.log('[inbox-browser] PASS: 56-message pagination, desktop viewport bounds, mobile list/reader, no dropdowns, quota draft retention, send identity, Gmail fallback, safe text/zero external requests, German translation into Italian/English, original toggle, translation retry and clipboard fallback. '+out);
 await page.goto('http://127.0.0.1:'+port+'/inbox');await page.setViewportSize({width:390,height:844});await page.locator('.mail-row').first().waitFor();await page.screenshot({path:join(out,'inbox-mobile-list.png'),fullPage:false});
 assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
 assert.ok(await page.evaluate(()=>document.querySelector('.mail-mobile-sync').getBoundingClientRect().bottom<=document.querySelector('.lavorai-mobile-bottom-nav').getBoundingClientRect().top),'Gmail sync stays above the bottom navigation');
 await page.locator('.mail-row').first().focus();await page.keyboard.press('Enter');await page.getByRole('textbox',{name:'Testo risposta'}).waitFor();await page.getByRole('button',{name:'Chiudi avviso'}).click();await page.screenshot({path:join(out,'inbox-mobile-conversation.png'),fullPage:false});assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
 assert.equal(await page.locator('.mail-inline-context.mail-context-job').isVisible(),false);
 await details.click();assert.equal(await page.locator('.mail-inline-context.mail-context-job').isVisible(),true);await details.click();
 for(const width of [320,820,1100]){
   await page.setViewportSize({width,height:844});
   assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),'No horizontal overflow at '+width);
 }
 await page.setViewportSize({width:390,height:844});
 for(const width of [1092,683]){
   await page.setViewportSize({width,height:width===683?384:614});
   assert.ok(await page.locator('.mail-workspace').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'No horizontal overflow in zoom-equivalent view '+width);
 }
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'Torna ai messaggi'}).click();await page.locator('.mail-row').first().waitFor();
 await page.waitForFunction(()=>document.activeElement?.matches('.mail-row[aria-pressed=true]'));
 const mailList=page.locator('.mail-message-list');
 const activeRow=()=>page.evaluate(()=>document.activeElement?.dataset.messageId);
 const scrollTop=()=>mailList.evaluate(el=>el.scrollTop);
 const prepareList=async index=>{
   const row=page.locator('.mail-row').nth(index);
   const id=await row.getAttribute('data-message-id');
   await row.evaluate(el=>{const list=el.parentElement;list.scrollTop+=el.getBoundingClientRect().top-list.getBoundingClientRect().top-54;});
   return {row,id,top:await scrollTop()};
 };
 const checkVisibleRowFocus=()=>page.evaluate(()=>{
   const row=document.activeElement, list=document.querySelector('.mail-message-list');
   if(!row?.matches('.mail-row[aria-pressed=true]')||!list) return false;
   const bounds=list.getBoundingClientRect(), rect=row.getBoundingClientRect();
   return rect.top>=bounds.top && rect.bottom<=bounds.bottom;
 });
 await page.getByRole('button',{name:'Pagina successiva',exact:true}).click();
 const opened=await prepareList(10);
 assert.ok(opened.top>0);
 await opened.row.click();
 await page.waitForFunction(()=>document.activeElement?.matches('.mail-back'));
 await page.getByRole('textbox',{name:'Testo risposta'}).fill('Bozza dalla seconda pagina');
 await page.getByRole('button',{name:'Torna ai messaggi'}).click();
 assert.equal(await activeRow(),opened.id);
 assert.equal(await scrollTop(),opened.top,'Back restores the exact message-list offset');
 assert.match(await page.locator('.mail-pagination').innerText(),/21–40/);
 assert.equal(await checkVisibleRowFocus(),true);
 await opened.row.click();
 assert.equal(await page.getByRole('textbox',{name:'Testo risposta'}).inputValue(),'Bozza dalla seconda pagina');
 await page.evaluate(id=>window.__remove(id),opened.id);
 await page.getByRole('button',{name:'Torna ai messaggi'}).click();
 assert.notEqual(await activeRow(),opened.id);
 assert.equal(await checkVisibleRowFocus(),true,'When a row vanishes, focus the revealed fallback row, not another page or hidden element');
 assert.equal(await scrollTop(),opened.top,'A vanished row must not reset scrolling when the offset is valid');
 const empty=await prepareList(9); await empty.row.click();
 await page.evaluate(()=>window.__empty());
 await page.getByRole('button',{name:'Torna ai messaggi'}).click();
 await page.waitForFunction(()=>document.activeElement?.matches('.mail-list-heading h1'));
 await page.getByText('Nessun messaggio in arrivo').waitFor();
 await page.evaluate(()=>window.__restore());
 await page.getByRole('button',{name:'Inviate',exact:true}).click();
 const orphan=page.getByRole('button',{name:/former-contact@example.test/});
 await orphan.click();
 await page.getByText('Email originale non disponibile').waitFor();
 assert.equal(await page.getByRole('textbox',{name:'Testo risposta'}).count(),0);
 assert.ok(await page.locator('.mail-conversation').evaluate(el=>el.scrollHeight>el.clientHeight));
 await page.screenshot({path:join(out,'inbox-mobile-unavailable-original.png'),fullPage:false});
 await page.getByRole('button',{name:'Torna ai messaggi'}).click();
 assert.equal(await activeRow(),'00000000-0000-4000-8000-000000000100');
 await page.getByRole('button',{name:'In arrivo',exact:true}).click();
 await page.getByRole('button',{name:'Apri menu',exact:true}).click();
 assert.equal(await aiNav.isVisible(),false);
 await page.getByRole('button',{name:'Assistente AI',exact:true}).click();await panel.waitFor();
 assert.equal(await page.locator('.lavorai-sidebar-drawer').count(),0,'Opening the panel closes the mobile navigation');
 assert.equal(await page.locator('.lavorai-main').isVisible(),false,'Assistant gets its own view rather than overlapping the editor');
 await page.waitForFunction(()=>document.activeElement?.matches('#admin-ai-panel input'));
 assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
 await page.screenshot({path:join(out,'inbox-ai-panel-mobile.png'),fullPage:false});
 await page.getByRole('button',{name:'Chiudi assistente AI'}).click();await panel.waitFor({state:'hidden'});
 await page.waitForFunction(()=>document.activeElement?.matches('.lavorai-mobile-topbar .lavorai-menu-btn'));
 await page.locator('.mail-row').first().click();assert.ok(await expectSendNotCovered());
 await page.setViewportSize({width:1366,height:768});
 await page.goto('http://127.0.0.1:'+port+'/inbox?locale=en');
 await page.getByRole('textbox',{name:'Reply message'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Send reply',exact:true}).isVisible(),true);
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);console.log('[inbox-browser] PASS: 56-message pagination, desktop viewport bounds, mobile list/reader focus and scroll restoration with missing/empty fallback, EN controls, no dropdowns, quota draft retention, send identity, Gmail fallback, safe text/zero external requests. '+out);
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
