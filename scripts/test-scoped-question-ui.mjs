/** Real QuestionsView with synthetic owned forms and isolated API boundaries. */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import serverChromium from '@sparticuz/chromium';
const out = join(process.cwd(), 'output/playwright/question-continuation');
await mkdir(out, { recursive: true });
const fingerprint = (label, kind, options) => createHash('sha256').update(JSON.stringify([label, kind, options])).digest('hex');
const card = (applicationId, company, title, label, kind, options) => {
  const fp = fingerprint(label, kind, options);
  return { id: `${applicationId}:${fp}`, applicationId, fingerprint: fp, labelKey: label.toLowerCase(), label, kind, options,
    answer: '', source: 'pending', suggestion: null, suggestionSource: null, requiresApplicationScope: true,
    applications: [{ id: applicationId, company, title, location: 'Milano', description: 'Synthetic role for local verification' }] };
};
const cards = [card('alpha', 'Alpha Studio', 'Product Designer', 'I agree', 'checkbox', []),
  card('beta', 'Beta Company', 'UX Researcher', 'I agree', 'checkbox', []),
  card('gamma', 'Gamma Team', 'Engineer', 'Work arrangement', 'radio', ['Onsite', 'Remote']),
  card('delta', 'Delta Agency', 'Developer', 'Work arrangement', 'radio', ['Hybrid', 'Remote'])];
const stub = {
  'next/navigation': `export const useRouter = () => ({refresh(){}}); export const usePathname = () => '/questions'; export const useSearchParams = () => new URLSearchParams(location.search);`,
  'next-auth/react': `export const signOut=()=>{};`,
  'next/link': `import React from 'react'; export default function Link(props) { return React.createElement('a', props); }`,
  '@/components/design/company-logo': `export const CompanyLogo = () => null; export const companyColor = () => '#226644';`,
};
await build({
  stdin: { contents: `import React from 'react'; import { createRoot } from 'react-dom/client'; import { QuestionsView } from './src/app/(app)/questions/questions-view'; import { PrivacyConsentForm } from './src/components/privacy-consent-form'; import {NextIntlClientProvider} from 'next-intl'; import {SWRConfig} from 'swr'; import it from './messages/it.json'; import {AppShell} from './src/components/design/app-shell'; import { continuationGuidance } from './src/lib/application-continuation-guidance';
  window.__requests = []; window.__fail = false; window.__resumed = false; window.__cards = ${JSON.stringify(cards)};
  if (new URLSearchParams(location.search).has('dense')) window.__cards.push(...${JSON.stringify(Array.from({length:82},(_,i)=>card(
    `synthetic-${i}`, "Sample Studio – International Product Engineering Operations", "Senior systems reliability engineer and technical lead", 
    `Question ${i+5}: describe your experience implementing a multi-stage workflow for teams with long names and several responsibilities.`, "textarea", []
  )))});

  window.fetch = async (url, options) => { if(url === '/api/preferences') return Response.json({locale:'it'});
    if(url === '/api/sidebar-stats') return Response.json({applications:42,inbox:18,matches:12,questions:86});
    window.__requests.push({url, options});
    if(url === '/api/account/privacy-consent') return {ok: !window.__privacyFailure};
    if (!options?.method) { const appId = new URL(url, location.origin).searchParams.get('applicationId'); const visible = window.__cards.filter(card => !appId || card.applicationId === appId); if (appId && !visible.length) return {ok:false,status:404}; return { ok: true, json: async () => ({ questions: visible, waitingApplications: visible.length, locale: 'en', continuations: [{ applicationId: 'alpha', company: 'Alpha Studio', title: 'Product Designer', canResume: !window.__resumed && window.__cards[0].answer === 'Yes', reason: 'answers_incomplete', proofDigest: 'a'.repeat(64) }, { applicationId: 'beta', company: 'Beta Company', title: 'UX Researcher', canResume: false, reason: 'continuation_proof_missing', proofDigest: null, guidance: continuationGuidance('continuation_proof_missing', 'beta', true) }, { applicationId: 'delta', company: 'Delta Agency', title: 'Developer', canResume: false, reason: 'privacy_consent_missing', proofDigest: null, guidance: continuationGuidance('privacy_consent_missing', 'delta', true) }].filter(app => (!appId || app.applicationId === appId) && !(app.applicationId === 'alpha' && window.__resumed)) }) }; }
    const body = JSON.parse(options.body);
    if (body.reuseCvOnly) return {ok:true,json:async()=>({ok:true})};
    if(window.__fail) return {ok:false,status:409,json:async()=>({error:'questions_changed_reload'})};
    if (body.resumeApplications) { window.__resumed = true; return {ok:true,json:async()=>({requeued:1})}; }
    for (const answer of body.answers) { const card = window.__cards.find(card => card.applicationId === answer.applicationId && card.fingerprint === answer.fingerprint); card.answer = answer.answer; card.source = 'user'; }
    return {ok:true,json:async()=>({saved:body.answers.length,requeued:0,remainingApplications:4})};
  };
  createRoot(document.getElementById('root')).render(<NextIntlClientProvider locale="it" messages={it}><SWRConfig value={{dedupingInterval:999999}}><AppShell sidebarProps={{userName:'Sofia Marini',userPlan:'Pro',isAdmin:true}}><QuestionsView />{!new URLSearchParams(location.search).has('dense')&&<div className="settings-workspace ds-section-card m-4 p-4" id="privacy-consent"><h2>Privacy consent</h2><PrivacyConsentForm recorded={false} locale="en" /></div>}</AppShell></SWRConfig></NextIntlClientProvider>);`, resolveDir: process.cwd(), loader: 'tsx' },
  bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', outfile: join(out, 'questions.js'),
  plugins: [{ name: 'isolated-boundaries', setup(builder) {
    builder.onResolve({ filter: /.*/ }, args => args.path in stub ? { path: args.path, namespace: 'test-stub' } : undefined);
    builder.onLoad({ filter: /.*/, namespace: 'test-stub' }, args => ({ contents: stub[args.path], loader: 'js', resolveDir: process.cwd() }));
  } }],
});
execFileSync(process.execPath, ['node_modules/tailwindcss/lib/cli.js', '-i', 'src/app/globals.css', '-o', join(out, 'base.css')], { stdio: 'pipe' });
const shellSource = await readFile('src/components/design/app-shell.tsx','utf8');
const shellCss = shellSource.split('<style>{`')[1].split('`}</style>')[0];
await writeFile(join(out, 'questions.css'), (await Promise.all([
  join(out, 'base.css'),'src/components/ui-premium/premium.css','src/components/ui-premium/shell.css',
  'src/components/design/product-workspace.css','src/components/design/user-workspace.css','src/components/design/cohesive-workspace.css','src/components/design/workspace-finish.css','src/app/(app)/questions/questions.css',
].map(path=>readFile(path,'utf8')))).join('\n')+'\n'+shellCss);

await writeFile(join(out, 'index.html'), '<!doctype html><html lang="it" data-theme="dark"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/questions.css"></head><body style="font-family:Arial,sans-serif"><div id="root"></div><script src="/questions.js"></script></body></html>');
const server = createServer(async (request, response) => {
  const file = request.url === '/questions.js' ? 'questions.js' : request.url === '/questions.css' ? 'questions.css' : 'index.html';
  response.setHeader('Content-Type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html');
  response.end(await readFile(join(out, file)));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
let browser;
try {
  browser = await chromium.launch(process.platform === 'darwin' ? { channel: 'chrome', headless: true } : { executablePath: await serverChromium.executablePath(), args: serverChromium.args, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [], external = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    if (!route.request().url().startsWith(`http://127.0.0.1:${port}/`)) { external.push(route.request().url()); return route.abort(); }
    return route.continue();
  });
  await page.goto(`http://127.0.0.1:${port}/questions?applicationId=beta`);
  await page.locator('article.qa-row').first().waitFor();
  assert.equal(await page.locator('article.qa-row').count(), 1);
  assert.match(await page.locator('article.qa-row').innerText(), /Beta Company/);
  assert.equal(await page.getByRole('link', {name:'Tutte le domande',exact:true}).getAttribute('href'), '/questions');
  assert.equal(await page.evaluate(() => window.__requests.find(r=>String(r.url).startsWith('/api/questions')).url), '/api/questions?applicationId=beta');
  await page.goto(`http://127.0.0.1:${port}/questions?applicationId=missing`);
  await page.getByText('Domande non disponibili', { exact: true }).waitFor();
  assert.equal(await page.locator('article.qa-row').count(), 0);
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.locator('article.qa-row').nth(3).waitFor();
  const alpha = page.locator('article.qa-row').filter({ hasText: 'Alpha Studio' });
  const beta = page.locator('article.qa-row').filter({ hasText: 'Beta Company' });
  assert.equal(await alpha.count(), 1); assert.equal(await beta.count(), 1);
  assert.match(await alpha.innerText(), /I agree/); assert.match(await beta.innerText(), /I agree/);
  assert.match(await alpha.innerText(), /Product Designer/); assert.match(await beta.innerText(), /UX Researcher/);
  await page.screenshot({ path: join(out, 'desktop-distinct-employers.png'), fullPage: true });
  await alpha.locator('.qa-row-head').click();
  assert.equal(await alpha.locator('input:checked').count(), 0, 'Generic legal consent must not be preselected');
  await alpha.locator('input[value="Yes"]').locator('..').click();
  await alpha.getByRole('button', { name: 'Salva risposta', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Risposta salvata' }).waitFor();
  let submissions = await page.evaluate(() => window.__requests.filter(request => request.options?.body && JSON.parse(request.options.body).answers).map(request => JSON.parse(request.options.body)));
  assert.deepEqual(submissions[0].answers, [{ applicationId: 'alpha', fingerprint: cards[0].fingerprint, answer: 'Yes' }]);
  assert.equal(await page.evaluate(() => window.__requests.filter(request => request.options?.body && JSON.parse(request.options.body).resumeApplications).length), 0, 'Save must not confirm continuation');
  const confirmation = page.getByRole('button', { name: 'Conferma risposte e autorizza l’invio di questa candidatura' });
  await page.getByRole('button', { name: /Completate/ }).click();
  await alpha.locator('.qa-row-head').click();
  await alpha.locator('input[value="No"]').locator('..').click();
  assert.equal(await confirmation.isDisabled(), true, 'Unsaved edits cannot confirm the old answer');
  await alpha.locator('input[value="Yes"]').locator('..').click();
  assert.equal(await confirmation.isDisabled(), false);
  await confirmation.click();
  await page.getByRole('status').filter({ hasText: 'Ripresa confermata e in coda' }).waitFor();
  const confirmed = await page.evaluate(() => window.__requests.filter(request => request.options?.body && JSON.parse(request.options.body).resumeApplications).map(request => JSON.parse(request.options.body)));
  assert.deepEqual(confirmed, [{ resumeApplications: [{ applicationId: 'alpha', proofDigest: 'a'.repeat(64) }] }]);
  await page.getByRole('button', {name: 'Mostra (2)'}).click();
  assert.match(await page.locator('.qa-blocked-list').innerText(), /Beta Company/);
  await page.getByRole('button', { name: /Da rispondere/ }).click();
  await beta.locator('.qa-row-head').click();
  assert.equal(await beta.locator('input:checked').count(), 0, 'Saving Alpha consent must not select Beta consent');
  await beta.locator('input[value="No"]').locator('..').click();
  await beta.getByRole('button', { name: 'Salva risposta', exact: true }).click();
  await page.waitForFunction(() => window.__requests.filter(request => request.options?.body && JSON.parse(request.options.body).answers).length === 2);
  submissions = await page.evaluate(() => window.__requests.filter(request => request.options?.body && JSON.parse(request.options.body).answers).map(request => JSON.parse(request.options.body)));
  assert.deepEqual(submissions[1].answers, [{ applicationId: 'beta', fingerprint: cards[1].fingerprint, answer: 'No' }]);
  const delta = page.locator('article.qa-row').filter({ hasText: 'Delta Agency' });
  await delta.locator('.qa-row-head').click();
  assert.equal(await delta.locator('input[value="Hybrid"]').count(), 1);
  assert.equal(await delta.locator('input[value="Onsite"]').count(), 0);
  await delta.locator('input[value="Hybrid"]').locator('..').click();
  await page.evaluate(() => { window.__fail = true; });
  await delta.getByRole('button', { name: 'Salva risposta', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Il form o le risposte sono cambiati' }).waitFor();
  assert.equal(await delta.count(), 1, 'A failed CAS must not make the question look completed');
  const privacy = page.locator('#privacy-consent');
  assert.equal(await page.locator('.qa-blocked-list a[href="/settings#privacy-consent"]').getAttribute('href'), '/settings#privacy-consent');
  assert.equal(await page.locator('.qa-blocked-list a[href="/applications?id=beta&includeAll=1"]').getAttribute('href'), '/applications?id=beta&includeAll=1');
  assert.equal(await privacy.getByRole('checkbox').isChecked(), false);
  const consentButton = privacy.getByRole('button', {name:'Save privacy consent'});
  assert.equal(await consentButton.isDisabled(), true);
  assert.equal(await privacy.getByRole('link', {name:'Read the privacy notice'}).getAttribute('href'), '/privacy');
  await privacy.screenshot({ path: join(out, 'privacy-before-consent.png') });
  await privacy.getByRole('checkbox').check();
  await page.evaluate(() => { window.__privacyFailure = true; });
  await consentButton.click();
  await privacy.getByRole('alert').waitFor();
  await page.evaluate(() => { window.__privacyFailure = false; });
  await consentButton.click();
  await privacy.getByRole('status').filter({hasText:'Privacy consent recorded'}).waitFor();
  const privacyRequests = await page.evaluate(() => window.__requests.filter(request => request.url === '/api/account/privacy-consent').map(request => JSON.parse(request.options.body)));
  assert.deepEqual(privacyRequests, [{privacyConsent:true}, {privacyConsent:true}]);
  assert.equal(await page.evaluate(() => window.__requests.filter(request => request.options?.body && JSON.parse(request.options.body).resumeApplications).length), 1, 'Privacy consent does not confirm applications');
  await page.setViewportSize({ width: 360, height: 844 });
  await page.screenshot({ path: join(out, 'mobile-scoped-question.png'), fullPage: true });
  const widths = await page.evaluate(() => ({ body: document.body.scrollWidth, viewport: innerWidth }));
  assert.ok(widths.body <= widths.viewport, `Mobile overflow: ${JSON.stringify(widths)}`);
  for (const [width,height] of [[1440,900],[1366,768],[1024,640],[390,844],[320,640]]) {
    await page.setViewportSize({width,height});
    await page.goto(`http://127.0.0.1:${port}/questions?dense=1`);
    await page.getByText('1–5 di 86 domande',{exact:true}).waitFor();
    assert.equal(await page.locator('.qa-row').count(),5);
    assert.equal(await page.locator('.qa-overview').count(),1);
    assert.equal(await page.locator('.qa-aside').count(),0);
    if(process.env.SYSTEM_PREVIEW && [1366,390].includes(width)) {
      await page.evaluate(()=>document.documentElement.dataset.theme='dark');
      await page.screenshot({path:join(process.env.SYSTEM_PREVIEW,'Domande-'+width+'.png')});
    }
    for(let i=0;i<17;i++) await page.getByRole('button',{name:'Pagina successiva',exact:true}).click();
    assert.match(await page.locator('.qa-row').last().innerText(),/Question 86/);
    await page.locator('.qa-row-head').last().click();
    const save = page.getByRole('button',{name:'Salva risposta',exact:true}).last();
    await save.scrollIntoViewIfNeeded();
    assert.equal(await save.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight+1;
    }),true,`Reach last answer at ${width}×${height}`);
    const main=page.locator('.lavorai-main');
    assert.equal(await main.evaluate(el=>el.scrollWidth-el.clientWidth),0,`No sideways clipping at ${width}×${height}`);
    assert.equal(await page.locator('.qa-list').evaluate(el=>el.scrollHeight-el.clientHeight),0,'The list must never become a second scroller');
    await page.getByText('Le risposte valgono solo per questa candidatura.',{exact:false}).scrollIntoViewIfNeeded();
    assert.equal(await page.getByText('Le risposte valgono solo per questa candidatura.',{exact:false}).evaluate(el=>{
      const r=el.getBoundingClientRect();return r.right<=innerWidth+1&&r.bottom<=innerHeight+1;
    }),true,`Complete privacy note reachable at ${width}×${height}`);
    if(width===1366) await page.screenshot({path:join(out,'last-question-1366.png')});
    await page.getByRole('textbox',{name:'Cerca domande',exact:true}).fill('Question 86:');
    assert.equal(await page.locator('.qa-row').count(),1,'Search includes records outside the first page');
    assert.equal(await page.evaluate(()=>window.__requests.filter(request=>request.options?.body).length),0,'Layout and navigation never submit a response');
  }
  assert.deepEqual(errors, []); assert.deepEqual(external, []);
  console.log(`[scoped-question-ui] Real desktop/mobile rendering, independent employer consent, app+fingerprint payloads, distinct options and conflict state passed. Screenshots: ${out}`);
} finally { if (browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
