import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { smartrecruitersAdapter } from "../src/lib/portal-adapters/smartrecruiters";
import { EMPTY_PROFILE } from "../src/lib/cv-profile-types";
import type { ApplyInput } from "../src/lib/portal-adapters/types";
import { deriveApplicationLifecycle } from "../src/lib/application-lifecycle";

// Synthetic fixture of the observed public OneClick shell; no employer or
// candidate network calls. Actual Chromium handles open shadow roots.
async function main() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw Error("No Node network allowed"); };
  const browser = await chromium.launch({ headless: true, ...(process.env.WORKSPACE_CHROMIUM ? { executablePath: process.env.WORKSPACE_CHROMIUM } : {}) });
  const listing = "https://jobs.smartrecruiters.com/FixtureCo/123456789";
  const formPath = "/oneclick-ui/company/FixtureCo/publication/00000000-0000-4000-8000-000000000001";
  const form = "https://jobs.smartrecruiters.com" + formPath + "?dcr_ci=FixtureCo";
  const requests: string[] = [], writes: string[] = [];
  let link = form, moved = false, legacy = false, gates = 0;
  const dir = await mkdtemp(join(tmpdir(), "smartrecruiters-fixture-"));
  const cv = join(dir,"synthetic.pdf"); await writeFile(cv,"Synthetic data only");
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    await context.route("**/*", async route => {
      const r = route.request();
      if (r.method() !== "GET") { writes.push(r.url()); return route.abort(); }
      if (!r.isNavigationRequest()) return route.abort();
      requests.push(r.url());
      if (r.url() === listing) {
        if (legacy) return route.fulfill({ contentType: "text/html", body: `<h1>Fixture posting</h1><form><label>First name<input name="firstName" required></label><label>Last name<input name="lastName" required></label><label>Email<input name="email" type="email" required></label><label>Resume<input type="file" name="resume"></label><button type="submit">Submit application</button></form><script>document.querySelector('form').onsubmit=e=>{e.preventDefault();fetch('/submit',{method:'POST'}).catch(()=>{})}</script>` });
        if (moved) return route.fulfill({ contentType: "text/html", body: `<script>history.replaceState(null,"","/FixtureCo/234567890")</script><form><input name="firstName"><input name="lastName"></form>` });
        return route.fulfill({ contentType: "text/html", body: `<h1>Fixture posting</h1><a id="st-apply" href="${link}">I'm interested</a>` });
      }
      if (r.url() === form) return route.fulfill({ contentType: "text/html", body: `<h1>Fixture posting</h1><main id="shell"></main><script>
        const root = document.querySelector('#shell').attachShadow({mode:'open'});
        root.innerHTML = '<form><input type="file" aria-label="Upload profile image"><input id="first-name-input" aria-required="true"><input id="last-name-input" aria-required="true"><input id="email-input" type="email" aria-required="true"><input id="confirm-email-input" type="email" aria-required="true"><input id="spl-dropzone-file-input-1" type="file"><button>Next</button></form>';
        window.edits=[]; root.addEventListener('input',e=>{window.edits.push(e.target.id);fetch('/autosave',{method:'POST',body:'synthetic'}).catch(()=>{})});root.addEventListener('change',e=>window.edits.push(e.target.id));root.querySelector('form').onsubmit=e=>{e.preventDefault();fetch('/next',{method:'POST'}).catch(()=>{})};</script>` });
      return route.fulfill({ contentType: "text/html", body: '<form><input name="firstName"><input name="lastName"><input type="file"><button>Submit</button></form>' });
    });
    const page = await context.newPage();
    const input: ApplyInput = { profile: {...EMPTY_PROFILE, firstName:"Synthetic",lastName:"Person",email:"synthetic@example.invalid"}, userEmail:"synthetic@example.invalid",cvLocalPath:"/not-a-real-cv.pdf",clLocalPath:"/not-a-real-cover.pdf",coverLetterText:"Synthetic fixture",jobUrl:listing,dryRun:false,
      beforeCandidateData: async()=>{gates++;return true}, beforeSubmit: async()=>{gates++;return true} };
    const good = await smartrecruitersAdapter.apply(page,input);
    assert.equal(good.ok,false); if (good.ok || !('refusedBeforeSubmit' in good)) throw Error('Expected refusal');
    assert.equal(good.refusedBeforeSubmit,true); assert.match(good.error,/più passaggi/);
    assert.equal(page.url(),form); assert.deepEqual(await page.evaluate(()=> (window as any).edits),[]);
    assert.deepEqual(requests,[listing,form]); assert.deepEqual(writes,[]); assert.equal(gates,0);
    const lifecycle = deriveApplicationLifecycle({status:"ready_to_apply",submitConfirmation:"NOT_SUBMITTED",submittedVia:null,errorMessage:good.error,job:{url:listing},cvPdfPath:"synthetic.pdf"});
    assert.equal(lifecycle.status,"needs_manual"); assert.equal(lifecycle.nextAction,"apply_manually"); assert.equal(lifecycle.manual?.applyUrl,listing); assert.equal(lifecycle.evidence.type,"none");
    for (const bad of [form.replace('FixtureCo','OtherCo'),form.replace('jobs.smartrecruiters.com','jobs.smartrecruiters.com.invalid')]) {
      link=bad;requests.length=0; const result=await smartrecruitersAdapter.apply(page,input);
      assert.equal(result.ok,false); if (result.ok || !('refusedBeforeSubmit'in result)) throw Error('Expected refusal');
      assert.equal(result.refusedBeforeSubmit,true);assert.match(result.error,/non verificabile/);assert.deepEqual(requests,[listing]);
    }
    link=form; moved=true;requests.length=0;
    const redirected=await smartrecruitersAdapter.apply(page,input);
    assert.equal(redirected.ok,false); if (redirected.ok || !('refusedBeforeSubmit' in redirected)) throw Error('Expected redirect refusal: '+JSON.stringify({redirected,requests}));
    assert.equal(redirected.refusedBeforeSubmit,true);assert.match(redirected.error,/non verificabile/);assert.deepEqual(writes,[]);assert.equal(gates,0);
    assert.equal(smartrecruitersAdapter.matches('https://jobs.smartrecruiters.com.invalid/FixtureCo/123'),false);
    assert.equal(smartrecruitersAdapter.matches('http://jobs.smartrecruiters.com/FixtureCo/123'),false);
    moved=false;legacy=true;requests.length=0;
    const classic=await smartrecruitersAdapter.apply(page,{...input,cvLocalPath:cv,clLocalPath:cv,dryRun:true});
    assert.equal(classic.ok,true);if (!classic.ok) throw Error(JSON.stringify(classic));assert.equal(classic.confirmation,"DRY_RUN");
    assert.equal(await page.locator('input[name="firstName"]').inputValue(),"Synthetic");assert.equal(await page.locator('input[name="email"]').inputValue(),"synthetic@example.invalid");
    assert.equal(await page.locator('input[type="file"]').evaluate(el=>(el as HTMLInputElement).files?.[0]?.name),"synthetic.pdf");
    assert.deepEqual(requests,[listing]);assert.deepEqual(writes,[]);assert.equal(gates,0);
    console.log('PASS SmartRecruiters OneClick browser: listing-bound public route, manual handoff (not submitted), no candidate edits, uploads, Next, POST or gate calls; cross-company/lookalike/redirect refused; legacy form dry run preserved.');
  } finally { await browser.close(); globalThis.fetch=originalFetch; await rm(dir,{recursive:true,force:true}); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
