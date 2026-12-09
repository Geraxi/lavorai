import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { greenhouseAdapter } from "@/lib/portal-adapters/greenhouse";
import { questionFingerprint } from "@/lib/application-question-answers";
import { parseVerifiedSubmissionReceipt } from "@/lib/submission-receipt";
import { digest } from "./draft";
import { beginTransmit, canUseClaim, claimPilotDraft, finishPilot, readDraft } from "./store";
import { PILOT_JOB_ID, PILOT_JOB_URL, PILOT_OPTIONS, PILOT_POST_URL, PILOT_QUESTION, pilotStopped } from "./scope";

export type FixtureMode = "normal"|"expired"|"duplicate"|"login"|"payment"|"captcha"|"extra_required"|"ambiguous";

const question = {label:PILOT_QUESTION,kind:"select" as const,options:[...PILOT_OPTIONS]};

function document(mode:FixtureMode) {
  if (mode==="expired" || mode==="duplicate" || mode==="login" || mode==="payment" || mode==="captcha") {
    return `<!doctype html><meta charset="utf-8"><title>Synthetic Greenhouse fixture</title><p data-fixture-block="${mode}">Synthetic gate: ${mode}</p>`;
  }
  return `<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-lavorai-pilot'; connect-src 'self'; form-action 'self'; base-uri 'none'">
    <title>Synthetic Greenhouse fixture</title><h1>Test application, no real employer</h1>
    <form method="post" action="${PILOT_POST_URL}" enctype="multipart/form-data">
    <label for="first_name">First Name</label><input id="first_name" name="first_name" required>
    <label for="last_name">Last Name</label><input id="last_name" name="last_name" required>
    <label for="email">Email</label><input type="email" id="email" name="email" required>
    <label for="resume">Resume</label><input type="file" id="resume" name="resume" accept="application/pdf" required><span id="upload-status"></span>
    <label for="cover_letter_text">Cover Letter</label><textarea id="cover_letter_text" name="cover_letter_text"></textarea>
    <label for="sponsor">${PILOT_QUESTION}</label><select required id="sponsor" name="sponsor"><option value="">Select</option><option>Yes</option><option>No</option></select>
    ${mode === "extra_required" ? '<label for="extra">What is your notice period?</label><input required id="extra" name="extra">' : ""}
    <button type="submit">Submit application</button></form>
    <script nonce="lavorai-pilot">
      document.querySelector("#resume").addEventListener("change", event => {
        document.querySelector("#upload-status").textContent = event.target.files[0]?.name ?? "";
      });
      document.querySelector("form").addEventListener("submit", async event => {
        event.preventDefault();
        const form = event.target, fields = new FormData(form);
        const file = fields.get("resume");
        if (!(file instanceof File)) return;
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (const byte of bytes) binary += String.fromCharCode(byte);
        await fetch(form.action, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({
          firstName:fields.get("first_name"), lastName:fields.get("last_name"), email:fields.get("email"),
          answer:fields.get("sponsor"), coverLetter:fields.get("cover_letter_text"),
          fileName:file.name, cvBase64:btoa(binary),
        })});
      });
    </script>`;
}

export async function runGreenhouseFixture(id:string, mode:FixtureMode = "normal") {
  const claimed = await claimPilotDraft(id);
  if (!claimed) return { posts:0, state:"unavailable" as const };
  const {row,claimToken} = claimed;
  const {revision} = row;
  let posts = 0;
  let postsAllowed = false;
  let receiptId: string|undefined;
  const end = async (result:Parameters<typeof finishPilot>[3]) => {
    const recorded=await finishPilot(id,claimToken,revision,result);
    return {posts,state:recorded?result.state:"unavailable" as const};
  };

  let folder: string|undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>>|undefined;
  try {
    const {snapshot,pdf} = readDraft(row);
    if (!snapshot.answer) return await end({state:"needs_user_input",failure:"required_answer"});
    folder = await mkdtemp(join(tmpdir(),"lavorai-review-fixture-"));
    const cv = join(folder,"CV-revisione.pdf");
    const cover = join(folder,"Lettera-revisione.txt");
    await Promise.all([writeFile(cv,pdf,{mode:0o600}), writeFile(cover,snapshot.coverLetter,{mode:0o600})]);
    // Use packaged Chromium in the sandbox; stock Playwright Chromium can
    // be used locally via PLAYWRIGHT_BROWSERS_PATH and the override in CI.
    const pkg = (await import("@sparticuz/chromium")).default;
    pkg.setGraphicsMode = false;
    browser = await chromium.launch({executablePath: await pkg.executablePath(), args:[...pkg.args,"--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND"],headless:true,timeout:15_000});
    const context = await browser.newContext({serviceWorkers:"block",acceptDownloads:false});
    // Route all HTTP and WebSocket traffic. No handler ever continues to an
    // external host. The fixture looks like Greenhouse to reuse its adapter,
    // but response and receipt originate only from this test process.
    await context.routeWebSocket("**/*",route=>route.close());
    await context.route("**/*",async route => {
      const req=route.request(), url=req.url();
      if (req.method()==="GET" && req.isNavigationRequest() && (url===PILOT_JOB_URL || url===PILOT_JOB_URL+"/apply")) {
        return route.fulfill({contentType:"text/html",body:document(mode)});
      }
      if (url!==PILOT_POST_URL || req.method()!=="POST" || !postsAllowed || posts || pilotStopped()) return route.abort();
      posts++;
      let verified=false;
      try {
        const payload=req.postDataBuffer();
        if (payload && payload.length<2_000_000) {
          const form=JSON.parse(payload.toString("utf8"));
          verified=typeof form.cvBase64==="string" && form.fileName==="CV-revisione.pdf" &&
            digest(Buffer.from(form.cvBase64,"base64"))===snapshot.cvDigest &&
            form.coverLetter===snapshot.coverLetter &&
            form.firstName===snapshot.tailored.firstName && form.lastName===snapshot.tailored.lastName &&
            form.email===snapshot.tailored.email && form.answer===snapshot.answer;
        }
      } catch { verified=false; }
      if (!verified) return route.fulfill({status:422,json:{success:false,status:"payload_mismatch"}});
      if (mode==="ambiguous") return route.fulfill({status:503,json:{status:"unavailable"}});
      receiptId="fixture-"+randomUUID();
      return route.fulfill({status:201,json:{application_id:receiptId}});
    });
    const page=await context.newPage();
    await page.goto(PILOT_JOB_URL,{waitUntil:"domcontentloaded",timeout:10_000});
    const stop=page.locator("[data-fixture-block]");
    if (await stop.count()) {
      const reason=await stop.getAttribute("data-fixture-block");
      if (reason==="expired" || reason==="duplicate") return await end({state:reason,failure:`fixture_${reason}`});
      return await end({state:"blocked",failure:`fixture_${reason??"preflight"}`});
    }
    const outcome=await greenhouseAdapter.apply(page,{
      profile:snapshot.tailored,
      userEmail:snapshot.tailored.email, cvLocalPath:cv, clLocalPath:cover, coverLetterText:snapshot.coverLetter,
      jobUrl:PILOT_JOB_URL, dryRun:false, autonomous:false,
      storedAnswers:[{...question,fingerprint:questionFingerprint(question),answer:snapshot.answer}],
      onPreTransmissionPause:async()=>true,
      beforeCandidateData:()=>canUseClaim(id,claimToken,row.digest),
      beforeSubmit:async()=>{postsAllowed=await beginTransmit(id,claimToken,row.digest,revision);return postsAllowed;},
      beforeVerificationSubmit:async()=>false,
    });
    const proof=outcome.ok && "receipt" in outcome && outcome.receipt
      ? parseVerifiedSubmissionReceipt(JSON.stringify(outcome.receipt),"portal_greenhouse") : null;
    if (proof?.kind==="http" && posts===1 && receiptId && proof.receiptId===receiptId &&
        proof.jobId===PILOT_JOB_ID && proof.endpoint===PILOT_POST_URL) {
      const submitted=await end({state:"submitted",receiptId});
      // Notification pressure can never erase or block the application receipt.
      // A missed enqueue can be reconstructed from the proven receipt later.
      if(submitted.state==="submitted") await import("./mail/outbox").then(({enqueueFixtureReceipt})=>enqueueFixtureReceipt(id)).catch(()=>null);
      return submitted;
    }
    if (posts || postsAllowed) return await end({state:"failed",failure:"submission_unconfirmed_no_retry"});
    if (outcome.status==="needs_user_input") return await end({state:"needs_user_input",failure:"required_form_answer"});
    if (outcome.status==="captcha") return await end({state:"blocked",failure:"captcha"});
    return await end({state:"blocked",failure:`preflight_${outcome.status}`});
  } catch {
    // Don't log payload, browser exceptions, names, CVs, answers or URLs.
    return await end({state:"failed",failure:postsAllowed?"submission_unconfirmed_no_retry":"fixture_worker_error"});
  } finally { await browser?.close().catch(()=>{}); if (folder) await rm(folder,{recursive:true,force:true}); }
}
