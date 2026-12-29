import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import { preparePaidAssistedReview, PAID_REVIEW_POOL_LIMIT } from "../src/lib/paid-assisted-review";
import { assistedReviewEnabled } from "../src/lib/assisted-review-feature";
import { parsePacket, approvePacket, digest, revisePacket, readAssistedForm } from "../src/lib/assisted-packet";
import { applicationDeliveryView } from "../src/lib/application-delivery-view";
import { countsTowardQuota } from "../src/lib/daily-application-cap";
import { catalogueJobVisible } from "../src/lib/job-catalogue-policy";
import { readFileSync } from "node:fs";

// Synthetic data only. Neither actual provider nor database is contacted.
const now = new Date();
const owner = { email: "customer@synthetic.invalid", suspendedAt: null, emailVerified: now,
  onboardedAt: now, privacyConsentAt: now, tier: "pro", subscriptionStatus: "active", currentPeriodEnd: new Date(+now+86400000),
  pausedUntil: null, seniority: "mid", avoidCompanies: null,
  preferences: { autoApplyMode: "auto", rolesJson: '["Graphic Designer"]', locationsJson: '["Milano"]', sourcesJson: '["recruitee"]', employmentType: "employee", salaryMin: 0, protectedCategory: false, matchMin: 50 },
  cvProfile: { title: "Graphic Designer", summary: "Graphic design and Figma", skillsJson:'[{"name":"Figma"}]', experiencesJson:"[]" },
  cvDocuments: [{ id: "owned-cv", originalFilename: "synthetic.pdf" }], applicationSessions: [] };
const job = { id: "job-1", externalId: "42", source: "recruitee", url: "https://fixture.recruitee.com/o/designer", title: "Graphic Designer", company: "Synthetic", description: "Graphic design in Milano. Figma.", location: "Milano", contractType: "employee", remote: false, salaryMin: null, salaryMax: null, protectedCategory: false, closedAt: null, applicationFormCapability: "questions", publicationVerifiedAt: now };
let activeOwner:any=owner, activeJob:any=job, lockedOwner:any=owner, lockedJob:any=job, dismissed=false, existing=false;
let gets=0, creates:any[]=[]; let extraJobs:any[]=[];
const tx = { $queryRaw: async () => [1], user:{findUnique:async()=>lockedOwner}, job:{findUnique:async()=>lockedJob}, jobDismissal:{findUnique:async()=>dismissed?{}:null}, application:{findFirst:async()=>existing||creates.length?{id:'exists'}:null,create:async({data}:any)=>{creates.push(data);return{id:'draft'};}}};
// Serialize two competing scheduler invocations at the same owner boundary.
let lock = Promise.resolve();
const db = { user:{findUnique:async()=>activeOwner}, job:{findMany:async(q:any)=>{assert.equal(q.take,PAID_REVIEW_POOL_LIMIT);assert.equal(q.where.applicationFormCapability,"questions");assert.deepEqual(q.where.dismissals,{none:{userId:"owner"}});return [activeJob,...extraJobs];}}, application:{findFirst:async()=>existing||creates.length?{id:'exists'}:null}, $transaction:async(fn:any)=>{let unlock!:()=>void;const previous=lock;lock=new Promise<void>(r=>unlock=r);await previous;try{return await fn(tx);}finally{unlock();}} } as unknown as PrismaClient;
const form = { offer:{id:42,status:"published",options_cv:"required",open_questions:[{id:1,body:"Are you authorized to work here?",kind:"boolean",required:true}]} };
const fakeFetch: typeof fetch = async (input, init) => { gets++;assert.equal(init?.method,"GET");assert.equal(String(input),"https://fixture.recruitee.com/api/offers/designer");return new Response(JSON.stringify(form)); };
const reader: typeof readAssistedForm = (url,id)=>readAssistedForm(url,id,fakeFetch);
const deadline=()=>Date.now()+60_000;

async function main(){
  process.env.APPLICATIONS_PAUSED="false"; process.env.APPLICATION_SENDING_MODE="automatic";
  delete process.env.ASSISTED_OPPORTUNITIES_REVIEW;
  delete process.env.APPLICATION_PROVIDER_POLICY; delete process.env.ORDINARY_VALIDATION_APPLICATION_ID;
  assert.equal(assistedReviewEnabled({}),true);assert.equal(assistedReviewEnabled({ASSISTED_OPPORTUNITIES_REVIEW:"false"}),false);assert.equal(assistedReviewEnabled({ASSISTED_OPPORTUNITIES_REVIEW:"invalid"}),false);
  process.env.APPLICATION_PROVIDER_POLICY="recruitee_only"; process.env.APPLICATION_PROVIDER_NOT_BEFORE="2026-10-27T23:16:58.626Z";
  assert.equal(catalogueJobVisible(job as any,now),false,"question form must still be excluded from sending catalogue");
  for(const patch of [{privacyConsentAt:null},{subscriptionStatus:"past_due"},{pausedUntil:new Date(+now+10000)},{suspendedAt:now},{emailVerified:null},{onboardedAt:null},{preferences:{...owner.preferences,autoApplyMode:"manual"}},{cvDocuments:[]}]){
    activeOwner={...owner,...patch};assert.equal(await preparePaidAssistedReview(db,"owner",deadline(),reader),"none");
  }
  activeOwner=owner;
  for(const patch of [{closedAt:now},{applicationFormCapability:"unsupported"},{url:"https://evil.invalid/o/designer"},{title:"Accountant"},{location:"Athens"},{publicationVerifiedAt:new Date(+now-86400001)},{protectedCategory:true}]){activeJob={...job,...patch};assert.equal(await preparePaidAssistedReview(db,"owner",deadline(),reader),"none");}
  activeJob=job;
  activeOwner={...owner,applicationSessions:[{title:"Graphic Designer",label:"Graphic Designer",status:"paused",sentCount:0,targetCount:10,completedAt:null}]};assert.equal(await preparePaidAssistedReview(db,"owner",deadline(),reader),"none");activeOwner=owner;
  process.env.ASSISTED_OPPORTUNITIES_REVIEW="false";assert.equal(await preparePaidAssistedReview(db,"owner",deadline(),reader),"deferred");delete process.env.ASSISTED_OPPORTUNITIES_REVIEW;
  process.env.APPLICATIONS_PAUSED="true";assert.equal(await preparePaidAssistedReview(db,"owner",deadline(),reader),"deferred");process.env.APPLICATIONS_PAUSED="false";
  assert.equal(gets,0,"ineligible rows never fetch a provider form");
  lockedOwner={...owner,privacyConsentAt:null};assert.equal(await preparePaidAssistedReview(db,"owner",deadline(),reader),"none");lockedOwner=owner;
  dismissed=true;assert.equal(await preparePaidAssistedReview(db,"owner",deadline(),reader),"none");dismissed=false;
  existing=true;assert.equal(await preparePaidAssistedReview(db,"owner",deadline(),reader),"none");existing=false;
  // The best eligible form is stale/unavailable; a second verified eligible
  // job may still produce the one draft. No criteria or consent are widened.
  extraJobs=[{...job,id:"job-0",externalId:"43"}];
  const observed: import("../src/lib/paid-assisted-review").PaidReviewDiagnostics={};
  const fallbackReader: typeof readAssistedForm=async(url,id)=>{ if(id==="43") throw Error("fixture unavailable"); return reader(url,id); };
  assert.equal(await preparePaidAssistedReview(db,"owner",deadline(),fallbackReader,observed),"prepared");
  assert.equal(observed.form_unavailable,1);assert.equal(observed.prepared,1);assert.equal(observed.pool_rows,2);assert.equal(creates.length,1);
  creates=[];extraJobs=[];
  const result=await Promise.all([preparePaidAssistedReview(db,"owner",deadline(),reader),preparePaidAssistedReview(db,"owner",deadline(),reader)]);
  assert.deepEqual(result.sort(),["none","prepared"]);assert.equal(creates.length,1);
  const row=creates[0];assert.equal(row.userId,"owner");assert.equal(row.jobId,job.id);assert.equal(row.status,"assisted_draft");assert.equal(row.submitConfirmation,"NOT_SUBMITTED");assert.equal(row.sendStatus,"needs_user");assert.equal(row.consentGrantedAt,undefined);assert.equal(row.submittedAt,undefined);assert.equal(countsTowardQuota(row),false);assert.notEqual(applicationDeliveryView(row).phase,"confirmed");
  const packet=parsePacket(row.suggestionsJson);assert.deepEqual(packet.answers,{});assert.equal(packet.cvId,"owned-cv");assert.throws(()=>approvePacket(packet,digest(packet),packet.formHash),/answers_incomplete/);
  const answered=revisePacket(packet,{"1":"Yes"},"");assert.throws(()=>approvePacket(answered,digest(packet),packet.formHash),/review_changed/);assert.equal(approvePacket(answered,digest(answered),packet.formHash).state,"handoff");
  assert.match(readFileSync("src/lib/auto-apply-cron.ts","utf8"),/await preparePaidAssistedReview\(prisma, user.id, reviewDeadline, undefined, paidReviewDiagnostics\)/);
  assert.match(readFileSync("src/lib/attention-repository.ts","utf8"),/jobs\/review\/\$\{encodeURIComponent\(a.jobId\)\}/);
  console.log("PASS paid review recovery: verified question-only form → one owner-bound unsent draft → explicit candidate review; quota, privacy, role, paused round, duplicate race and stale consent checked; no provider POST");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
