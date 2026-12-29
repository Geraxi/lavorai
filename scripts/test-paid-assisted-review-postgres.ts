import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { NextRequest } from "next/server";

async function main() {
  const url = new URL(process.env.PAID_REVIEW_TEST_DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/lavorai_paid_review_test");
  // No production tokens or vendor calls; all test data and DB are disposable.
  const keep = { PATH: process.env.PATH, HOME: process.env.HOME };
  for (const k of Object.keys(process.env)) delete process.env[k];
  Object.assign(process.env, keep, { NODE_ENV:"test",DATABASE_URL:url.href,DIRECT_URL:url.href,
    APPLICATIONS_PAUSED:"false",APPLICATION_SENDING_MODE:"automatic",USER_NOTIFICATIONS_HOLD:"true",
    ASSISTED_OPPORTUNITIES_REVIEW:"true", PROVEN_CHANNEL_MODE:"all", APPLICATION_PROVIDER_POLICY:"recruitee_only",
    APPLICATION_PROVIDER_NOT_BEFORE:"2026-10-27T23:16:58.626Z", APPLY_GLOBAL_DAILY_CAP:"5" });
  const req = createRequire(resolve('src/lib/application-worker.ts'));
  const { prisma: db } = req('./db');
  try {
    assert.equal(Number((await db.$queryRawUnsafe("SELECT count(*) FROM pg_tables WHERE schemaname='public'"))[0].count),0,"refuse nonempty database");
    execFileSync(process.execPath,[resolve('node_modules/prisma/build/index.js'),'db','push','--skip-generate'],{stdio:'inherit',env:process.env});
    const now=new Date();
    const owner=await db.user.create({data:{email:'candidate@synthetic.invalid',name:'Synthetic',tier:'pro',subscriptionStatus:'active',currentPeriodEnd:new Date(+now+86400000),emailVerified:now,onboardedAt:now,privacyConsentAt:now,seniority:'mid',englishLevel:'b2',noticePeriod:'immediate',
      preferences:{create:{autoApplyMode:'auto',rolesJson:'["Graphic Designer"]',locationsJson:'["Milano"]',sourcesJson:'["recruitee"]',matchMin:50,employmentType:'both',salaryMin:0}},
      cvProfile:{create:{title:'Graphic Designer',summary:'Figma graphic design',skillsJson:'[{"name":"Figma"}]'}},cvDocuments:{create:{originalFilename:'synthetic.pdf',storagePath:'fixture-only',extractedText:'Synthetic CV'}}}});
    const job=await db.job.create({data:{externalId:'42',source:'recruitee',title:'Graphic Designer',company:'Synthetic',description:'Figma graphic design',location:'Milano',url:'https://fixture.recruitee.com/o/designer',applicationFormCapability:'questions',publicationVerifiedAt:now}});
    let gets=0;let enqueues=0;
    globalThis.fetch=async (input,init)=>{assert.equal(init?.method,'GET','no external candidate writes');assert.equal(String(input),'https://fixture.recruitee.com/api/offers/designer');gets++;return new Response(JSON.stringify({offer:{id:42,status:'published',options_cv:'required',open_questions:[{id:1,body:'Work authorization?',kind:'boolean',required:true}]}}));};
    function mock(path:string,exports:object){const id=req.resolve(path);req.cache[id]={id,filename:id,loaded:true,exports} as any;}
    mock('./application-queue',{enqueueApplication:async()=>{enqueues++;throw Error('review draft must never enqueue');}});
    mock('./session',{getCurrentUser:async()=>owner});
    const { runAutoApplyCron }=req('./auto-apply-cron');
    const first=await runAutoApplyCron();
    assert.equal(first.applicationsReviewDrafts,1);assert.equal(first.applicationsEnqueued,0);assert.equal(first.attempted,0);assert.equal(first.accepted,0);assert.equal(first.awaitingAction,1);
    const row=await db.application.findFirstOrThrow({where:{userId:owner.id,jobId:job.id}});
    assert.equal(row.status,'assisted_draft');assert.equal(row.submitConfirmation,'NOT_SUBMITTED');assert.equal(row.consentGrantedAt,null);assert.equal(row.submittedAt,null);assert.equal(row.submissionReceiptJson,null);
    assert.equal(await db.applicationSubmissionReservation.count(),0);
    assert.equal(await req('./application-worker-gates').reserveApplicationWork(row.id,db),null);
    const second=await runAutoApplyCron();assert.equal(second.applicationsReviewDrafts,0);assert.equal(second.applicationsEnqueued,0);assert.equal(await db.application.count(),1);
    const route=req('../app/api/applications/consent/route');
    for (const body of [{},{ids:[row.id]}]) {
      const res=await route.POST(new NextRequest('http://localhost/api/applications/consent',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}));
      assert.equal(res.status,200);assert.equal((await res.json()).enqueued,0);
    }
    const drain=await req('./queue-drain').drainQueuedApplications({processApplication:async()=>{throw Error('review draft reached worker');}});
    assert.equal(drain.claimed,0);assert.equal(drain.accepted,0);assert.equal(enqueues,0);
    const final=await db.application.findUniqueOrThrow({where:{id:row.id}});assert.equal(final.status,'assisted_draft');assert.equal(final.submitConfirmation,'NOT_SUBMITTED');
    const attention=await req('./attention-repository').getAttentionQueue(owner.id,'en');assert.ok(attention.items.some((x:any)=>x.href===`/jobs/review/${job.id}`&&x.detail.includes('not sent')));
    assert.equal((await req('./attention-repository').getAttentionQueue('another-owner','en')).items.length,0);
    assert.equal(gets,1);
    console.log('PASS production scheduler + isolated PostgreSQL: restricted catalogue/question-only paid match → 1 review draft; re-run, legacy consent (with/without ID), worker claim, self-heal and drain cannot send it; owner attention link; 0 POSTs, enqueues, reservations, accepted applications.');
  } finally { await db.$disconnect(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
