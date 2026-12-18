import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { localPilotDb } from "../src/lib/reviewed-apply/scope";
import { MAIL_ACCOUNT, classifyResendResponse, delayFromRetryAfter, mailPilotEnabled, usageSnapshot } from "../src/lib/reviewed-apply/mail/policy";

async function main() {
  const url=process.env.REVIEWED_MAIL_TEST_DATABASE_URL;
  assert.ok(url&&localPilotDb(url)&&new URL(url).pathname==="/lavorai_approved_pilot_mail","Require a disposable loopback test database");
  const keep={PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR};
  for (const key of Object.keys(process.env)) delete process.env[key];
  Object.assign(process.env,Object.fromEntries(Object.entries(keep).filter(([,v])=>v!==undefined)),{
    DATABASE_URL:url,DIRECT_URL:url,NODE_ENV:"test",APPROVED_APPLY_PILOT:"true",APPROVED_APPLY_MAIL_PILOT:"true",
    APP_ENCRYPTION_KEY:"local-mail-fixture-32-character-data-key",
  });
  assert.equal(mailPilotEnabled({...process.env,NODE_ENV:"production"}),false);
  assert.equal(mailPilotEnabled({...process.env,DIRECT_URL:"postgresql://remote.test/lavorai_approved_pilot_mail"}),false);
  assert.equal(classifyResendResponse(200,{},null).kind,"uncertain");
  assert.equal(classifyResendResponse(503,{name:"rate_limit_exceeded"},"2").kind,"uncertain");
  assert.equal(classifyResendResponse(429,{name:"unknown"},"2").kind,"uncertain");
  const stamp=new Date();
  assert.equal(delayFromRetryAfter("3",stamp),3000);
  assert.ok(delayFromRetryAfter(new Date(+stamp+10_000).toUTCString(),stamp)>=9000);

  const {prisma}=await import("../src/lib/db");
  try{
    const existing=await prisma.$queryRaw<Array<{count:bigint}>>`SELECT count(*) FROM pg_tables WHERE schemaname='public'`;
    assert.equal(Number(existing[0].count),0,"Refuse nonempty database");
    execFileSync(process.execPath,["node_modules/prisma/build/index.js","db","push","--skip-generate"],{stdio:"inherit"});
    await prisma.$executeRawUnsafe('DROP TABLE "ReviewedMailAttempt"');
    await prisma.$executeRawUnsafe('DROP TABLE "ReviewedMailOutbox"');
    await prisma.$executeRawUnsafe('DROP TABLE "ReviewedMailQuota"');
    const sql=readFileSync("prisma/migrations/20261209100000_reviewed_apply_mail_outbox/migration.sql","utf8");
    for(const stmt of sql.split(";").filter(s=>s.trim())) await prisma.$executeRawUnsafe(stmt);
    const {seedPilot}=await import("./seed-reviewed-apply-pilot");
    const {createPilotDraft,editPilotDraft,approvePilotDraft}=await import("../src/lib/reviewed-apply/store");
    const {runGreenhouseFixture}=await import("../src/lib/reviewed-apply/greenhouse-fixture");
    const m=await import("../src/lib/reviewed-apply/mail/outbox");

    function fakeUsage(daily=0, monthly=daily, sample=new Date(),limit=10){
      const resets=new Date(sample.getTime()+12*3600_000).toISOString();
      const received=Math.min(3,daily);
      return {object:"usage",emails:{
        daily:{used:daily,sent:daily-received,received,limit:100,resets_at:resets},
        monthly:{used:monthly,sent:monthly-received,received,limit:3000,resets_at:new Date(+sample+30*86400_000).toISOString()},
      },rate_limit:{limit}};
    }
    const sample=async(d=0,k=d)=>{const at=new Date();return m.saveFixtureUsage(fakeUsage(d,k,at),at);};
    const q=()=>prisma.reviewedMailQuota.findUniqueOrThrow({where:{account:MAIL_ACCOUNT}});
    const byId=(id:string)=>prisma.reviewedMailOutbox.findUniqueOrThrow({where:{id}});
    let accepted=0;
    const sends:string[]=[];
    const ok:Parameters<typeof m.drainFixtureMail>[0]=async mail=>{
      assert.match(mail.to,/^pilot-.*@example\.invalid$/);
      assert.match(mail.idempotencyKey,/^lavorai-review-mail\/[a-f0-9]{64}$/);
      assert.doesNotMatch(mail.text,/Alex|sponsor|\.pdf|@/i);
      sends.push(mail.idempotencyKey);
      ++accepted;
      return classifyResendResponse(200,{id:"fixture-email-"+randomUUID()},null);
    };
    assert.deepEqual(await m.drainFixtureMail(ok),{kind:"idle",reason:"usage_unavailable"});
    assert.throws(()=>usageSnapshot({...fakeUsage(),emails:{...fakeUsage().emails,daily:{...fakeUsage().emails.daily,received:7}}},stamp,stamp));
    const user=await seedPilot("pilot-mail@example.invalid");
    const draft=await createPilotDraft(user.id);
    const getDraft=()=>prisma.reviewedApplyPilot.findUniqueOrThrow({where:{id:draft.id}});
    const before=await getDraft();
    await editPilotDraft(user.id,draft.id,before.revision,before.digest,{coverLetter:"Synthetic receipt with no email contents",answer:"No"});
    const revision=await getDraft();
    await approvePilotDraft(user.id,draft.id,revision.revision,revision.digest);
    assert.deepEqual(await runGreenhouseFixture(draft.id),{posts:1,state:"submitted"},"Verified ATS receipt must persist without any mail quota yet");
    assert.ok((await getDraft()).receiptId);
    const routine=(await m.enqueueFixtureReceipt(draft.id))!;
    const repeated=await Promise.all(Array.from({length:8},()=>m.enqueueFixtureReceipt(draft.id)));
    assert.ok(repeated.every(x=>x?.id===routine.id));
    await prisma.reviewedMailOutbox.delete({where:{id:routine.id}});
    assert.equal(await m.repairFixtureReceiptOutbox(),1);
    assert.equal(await m.repairFixtureReceiptOutbox(),0);
    const notice=(await m.enqueueFixtureReceipt(draft.id))!;
    assert.ok(!(await byId(notice.id)).encryptedData?.includes(user.email));

    await sample(70,70);
    assert.deepEqual(await m.drainFixtureMail(ok),{kind:"idle",reason:"quota_day"});
    assert.equal((await byId(notice.id)).attempts,0);
    const critical=await m.enqueueCriticalProbe(user.id,"protected-headroom");
    const burst=await Promise.all(Array.from({length:12},()=>m.drainFixtureMail(ok)));
    assert.equal(burst.filter(x=>x.kind==="processed").length,1);
    assert.equal(accepted,1);
    assert.equal((await byId(critical.id)).state,"accepted");
    assert.equal((await byId(critical.id)).encryptedData,null);
    assert.equal((await byId(notice.id)).state,"queued");
    assert.equal(await prisma.reviewedMailAttempt.count(),1);
    assert.deepEqual(await m.drainFixtureMail(ok),{kind:"idle",reason:"cooldown"});
    await sleep(280);
    await sample(4,2800);
    assert.deepEqual(await m.drainFixtureMail(ok),{kind:"idle",reason:"quota_month"});
    await sample(4,4);
    assert.deepEqual(await m.drainFixtureMail(ok),{kind:"processed",state:"accepted"});
    assert.equal((await byId(notice.id)).state,"accepted");
    assert.equal((await getDraft()).state,"submitted");
    await sleep(280);

    const rate=await m.enqueueCriticalProbe(user.id,"rate-retry");
    const firstAt=Date.now();
    const keys:string[]=[];
    assert.deepEqual(await m.drainFixtureMail(async env=>{
      keys.push(env.idempotencyKey);return classifyResendResponse(429,{name:"rate_limit_exceeded"},"2");
    }),{kind:"processed",state:"queued"});
    assert.ok(+(await q()).nextStartAt!>=firstAt+2000);
    assert.deepEqual(await m.drainFixtureMail(ok),{kind:"idle",reason:"cooldown"});
    await sleep(2160);
    assert.deepEqual(await m.drainFixtureMail(async env=>{keys.push(env.idempotencyKey);return ok(env);}),{kind:"processed",state:"accepted"});
    assert.equal(keys[0],keys[1]);
    assert.equal((await byId(rate.id)).attempts,2);
    await sleep(280);

    const uncertain=await m.enqueueCriticalProbe(user.id,"ambiguous-timeout");
    assert.deepEqual(await m.drainFixtureMail(async()=>{throw new Error("synthetic transport failure");}),{kind:"processed",state:"uncertain"});
    assert.equal((await byId(uncertain.id)).encryptedData,null);
    await sleep(280);
    assert.deepEqual(await m.drainFixtureMail(ok),{kind:"idle",reason:"empty"});
    const crash=await m.enqueueCriticalProbe(user.id,"worker-crash");
    assert.equal((await m.reserveFixtureMail()).kind,"claim");
    await prisma.reviewedMailQuota.update({where:{account:MAIL_ACCOUNT},data:{inFlightUntil:new Date(Date.now()-1000)}});
    assert.deepEqual(await m.drainFixtureMail(ok),{kind:"idle",reason:"cooldown"});
    assert.equal((await byId(crash.id)).state,"uncertain");
    await sleep(280);

    const held=await m.enqueueCriticalProbe(user.id,"empty-budget");
    await sample(100,3000);
    assert.deepEqual(await m.drainFixtureMail(ok),{kind:"idle",reason:"quota_day"});
    const epoch=new Date(Date.now()-7*60_000);
    await prisma.reviewedMailQuota.update({where:{account:MAIL_ACCOUNT},data:{sampledAt:epoch}});
    assert.deepEqual(await m.drainFixtureMail(ok),{kind:"idle",reason:"usage_unavailable"});
    await sample(2,2);
    process.env.APPROVED_APPLY_MAIL_STOP="true";
    assert.deepEqual(await m.drainFixtureMail(ok),{kind:"idle",reason:"stopped"});
    delete process.env.APPROVED_APPLY_MAIL_STOP;
    assert.equal((await byId(held.id)).attempts,0);
    assert.equal(sends.length,3);
    // 117 different queued notifications and 117 simultaneous workers on
    // the same provider account reproduce the shape of the historical burst.
    await Promise.all(Array.from({length:116},(_,i)=>m.enqueueCriticalProbe(user.id,`burst-${i}`)));
    assert.equal(await prisma.reviewedMailOutbox.count({where:{state:"queued"}}),117);
    const beforeBurst=accepted;
    const many=await Promise.all(Array.from({length:117},()=>m.drainFixtureMail(ok)));
    assert.equal(accepted-beforeBurst,1);
    assert.equal(many.filter(result=>result.kind==="processed").length,1);
    assert.equal(await prisma.reviewedMailOutbox.count({where:{state:"queued"}}),116);
    const ledger=await prisma.reviewedMailAttempt.count();
    await prisma.user.delete({where:{id:user.id}});
    assert.equal(await prisma.reviewedMailOutbox.count(),0,"Remove user envelope and outbox records on account deletion");
    assert.equal(await prisma.reviewedMailAttempt.count(),ledger,"Deletion cannot free possible attempts back into the shared quota");
    console.log("PASS PostgreSQL + fake Greenhouse and fake mail: 117 concurrent drains, one reservation; shared quota/headroom, 429 cooldown and stable key, unknown/expired lease no retry, stop and deletion");
  }finally{await prisma.$disconnect();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
