import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { NextRequest, NextResponse } from 'next/server';

async function main(){
 const url=new URL(process.env.REVIEWED_SEND_TEST_DATABASE_URL??'');assert.equal(url.hostname,'127.0.0.1');assert.equal(url.pathname,'/lavorai_reviewed_send_test');
 const keep={PATH:process.env.PATH,HOME:process.env.HOME};for(const k of Object.keys(process.env))delete process.env[k];Object.assign(process.env,keep,{NODE_ENV:'test',DATABASE_URL:url.href,DIRECT_URL:url.href,ASSISTED_OPPORTUNITIES_REVIEW:'true',ASSISTED_RECRUITEE_DIRECT_SUBMIT_ENABLED:'true',APPLICATIONS_PAUSED:'false',APPLICATION_SENDING_MODE:'automatic',APPLY_GLOBAL_DAILY_CAP:'40',USER_NOTIFICATIONS_HOLD:'true'});
 const req=createRequire(resolve('src/lib/application-worker.ts'));const {prisma:db}=req('./db');
 try{
 assert.equal(Number((await db.$queryRawUnsafe("SELECT count(*) FROM pg_tables WHERE schemaname='public'"))[0].count),0,'refuse nonempty database');execFileSync(process.execPath,[resolve('node_modules/prisma/build/index.js'),'db','push','--skip-generate'],{stdio:'inherit',env:process.env});
 let owner='';class WError extends Error{constructor(public code:string,public status=400){super(code);}}
 function mock(path:string,exports:object){const id=req.resolve(path);req.cache[id]={id,filename:id,loaded:true,exports} as any;}
 mock('./workspace-mutation',{WorkspaceError:WError,workspaceReadOwner:async()=>owner,workspaceOwner:async(r:NextRequest)=>{if(r.headers.get('origin')!==r.nextUrl.origin)throw new WError('invalid_origin',403);return owner;},workspaceError:(e:any)=>NextResponse.json({error:e.code??'service_unavailable'},{status:e.status??503})});
 const original=Buffer.from('%PDF-1.4 synthetic candidate document');let bytes=original;
 mock('./storage',{readUserFile:async(path:string)=>{assert.match(path,/^fixture-cv-/);return bytes;}});
 let posts=0,mode='accepted',changedForm=false,gets=0;const offers=new Map<string,string>();
 globalThis.fetch=async (input,init)=>{
   const target=new URL(String(input));assert.equal(target.origin,'https://fixture.recruitee.com');const slug=target.pathname.split('/')[3];assert.ok(offers.has(slug));
   if(init?.method==='GET'){gets++;return new Response(JSON.stringify({offer:{id:offers.get(slug),status:'published',options_cv:'required',options_phone:'required',options_cover_letter:'optional',open_questions:[{id:1,body:changedForm?'Changed question':'Are you authorized to work here?',kind:'boolean',required:true},{id:2,body:'Experience',kind:'string',required:true}]}}));}
   assert.equal(init?.method,'POST');assert.equal(target.pathname,`/api/offers/${slug}/candidates`);posts++;const fd=init.body as FormData;
   assert.equal(fd.get('candidate[name]'),'Synthetic Applicant');assert.match(String(fd.get('candidate[email]')),/@synthetic.invalid$/);assert.equal(fd.get('candidate[phone]'),'+390212345678');assert.equal(fd.get('candidate[cover_letter]'),'Candidate reviewed letter');assert.equal(fd.get('candidate[open_question_answers_attributes][0][open_question_id]'),'1');assert.equal(fd.get('candidate[open_question_answers_attributes][0][flag]'),'false');assert.equal(fd.get('candidate[open_question_answers_attributes][1][content]'),'Reviewed answer');assert.deepEqual(Buffer.from(await (fd.get('candidate[cv]') as File).arrayBuffer()),original);
   if(mode==='throw')throw Error('synthetic timeout');if(mode==='rejected')return new Response(JSON.stringify({errors:{email:'Invalid'}}),{status:422});return new Response(JSON.stringify({candidate:{id:`synthetic-${posts}`}}),{status:201});};
 const route=req('../app/api/assisted-applications/route');const call=(body:any,origin='http://localhost')=>route.POST(new NextRequest('http://localhost/api/assisted-applications',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}));
 let sequence=0;
 async function fixture(){const n=++sequence;const now=new Date();const user=await db.user.create({data:{email:`candidate${n}@synthetic.invalid`,name:'Synthetic Applicant',tier:'pro',subscriptionStatus:'active',currentPeriodEnd:new Date(+now+86400000),emailVerified:now,privacyConsentAt:now,preferences:{create:{autoApplyMode:'hybrid',rolesJson:'["Graphic Designer"]',locationsJson:'["Milano"]',employmentType:'both',salaryMin:0}}}});owner=user.id;const slug=`graphic-${n}`;offers.set(slug,String(n));const job=await db.job.create({data:{externalId:String(n),source:'recruitee',title:'Graphic Designer',company:'Synthetic',description:'Synthetic role',location:'Milano',url:`https://fixture.recruitee.com/o/${slug}`,applicationFormCapability:'questions',publicationVerifiedAt:now}});const cv=await db.cVDocument.create({data:{userId:owner,originalFilename:'synthetic.pdf',storagePath:`fixture-cv-${n}`,extractedText:'Synthetic'}});const initial=await call({action:'prepare',jobId:job.id,cvId:cv.id});assert.equal(initial.status,200);let v=await initial.json();assert.equal(v.directSubmitAvailable,true);return{user,job,cv,v};}
 const save=async(f:any,answers={'1':'No','2':'Reviewed answer'})=>{owner=f.user.id;const r=await call({action:'save',id:f.v.id,cvId:f.cv.id,answers,cover:'Candidate reviewed letter',directReview:{name:'Synthetic Applicant',phone:'+390212345678'}});assert.equal(r.status,200,await r.clone().text());f.v=await r.json();return f.v;};
 const submit=(f:any,d=f.v.reviewDigest,approve=true)=>call({action:'submit_reviewed',id:f.v.id,reviewDigest:d,approve});
 const f=await fixture();
 // Reproduce the legacy schema on this isolated database before the review actions.
 await db.$executeRawUnsafe('ALTER TABLE "User" DROP COLUMN "productTourSeenAt"');
 try {
 assert.equal((await route.GET(new NextRequest('http://localhost/api/assisted-applications?id='+f.v.id))).status,200);
 assert.equal((await submit(f)).status,409);assert.equal(posts,0);
 await save(f,{'1':'No','2':''});assert.equal((await submit(f)).status,409);assert.equal(posts,0);
 await save(f);const prior=f.v.reviewDigest;await save(f,{'1':'No','2':'Edited'});assert.equal((await submit(f,prior)).status,409);await save(f);assert.equal((await submit(f,f.v.reviewDigest,false)).status,400);
 bytes=Buffer.from('%PDF-1.4 changed');assert.equal((await submit(f)).status,409);bytes=original;
 changedForm=true;assert.equal((await submit(f)).status,409);changedForm=false;
 await db.job.update({where:{id:f.job.id},data:{url:'https://fixture.recruitee.com/o/different'}});assert.equal((await submit(f)).status,409);await db.job.update({where:{id:f.job.id},data:{url:f.job.url}});
 process.env.APPLICATIONS_PAUSED='true';assert.equal((await submit(f)).status,409);process.env.APPLICATIONS_PAUSED='false';
 process.env.PORTAL_SUBMIT_DRY_RUN='true';assert.equal((await submit(f)).status,409);delete process.env.PORTAL_SUBMIT_DRY_RUN;
 process.env.PORTAL_SUBMIT_ENABLED='false';assert.equal((await submit(f)).status,409);delete process.env.PORTAL_SUBMIT_ENABLED;
 process.env.APPLICATION_PROVIDER_POLICY='recruitee_only';process.env.APPLICATION_PROVIDER_NOT_BEFORE='2026-10-27T23:16:58.626Z';assert.equal((await submit(f)).status,409);delete process.env.APPLICATION_PROVIDER_POLICY;
 assert.equal(posts,0);await db.user.update({where:{id:owner},data:{privacyConsentAt:null},select:{id:true}});assert.equal((await submit(f)).status,403);await db.user.update({where:{id:owner},data:{privacyConsentAt:new Date()},select:{id:true}});
 const pair=await Promise.all([submit(f),submit(f)]);assert.deepEqual(pair.map(x=>x.status).sort(),[200,409]);const result=await pair.find(x=>x.status===200)!.json();assert.equal(result.verifiedAcceptance,true);assert.equal(result.packet.state,'submitted');assert.equal(posts,1);const row=await db.application.findUniqueOrThrow({where:{id:f.v.id}});assert.equal(row.status,'success');assert.equal(row.sentProofType,'ats_submission_receipt');assert.equal(row.submittedVia,'portal_recruitee');assert.ok(row.submissionReceiptJson);assert.equal((await submit(f)).status,409);assert.equal(posts,1);
 await db.application.update({where:{id:row.id},data:{createdAt:new Date(Date.now()-86400000*7)}});assert.equal(await req('./daily-application-cap').countDailyCapUsage(db,owner),1,'older draft accepted now occupies today');
 } finally { await db.$executeRawUnsafe('ALTER TABLE "User" ADD COLUMN "productTourSeenAt" TIMESTAMP(3)'); }
 for(const outcome of ['throw','rejected']){mode=outcome;const q=await fixture();await save(q);const n=posts;const res=await submit(q);assert.equal(res.status,200,await res.clone().text());const view=await res.json();assert.equal(view.verifiedAcceptance,false);assert.equal(view.packet.state,outcome==='throw'?'unconfirmed':'rejected');const stored=await db.application.findUniqueOrThrow({where:{id:q.v.id}});assert.equal(stored.submittedAt,null);assert.equal(stored.submissionReceiptJson,null);assert.equal((await submit(q)).status,409);assert.equal(posts,n+1);assert.equal(await req('./application-worker-gates').reserveApplicationWork(stored.id,db),null);}
 assert.equal(await db.applicationSubmissionReservation.count(),3);assert.equal(await db.application.count({where:{status:'success'}}),1);assert.equal(posts,3);console.log('PASS reviewed direct submit despite missing optional tour column: exact user answers/contact/CV bytes, changed digest/document/form and revoked consent all stop before POST; explicit approval; 2-way race creates one receipt; 422/timeout not sent/unknown and no replay; restricted provider policy remains closed. Fake ATS only, real isolated PostgreSQL.');
 }finally{await db.$disconnect();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
