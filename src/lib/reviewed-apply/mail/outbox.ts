import { randomUUID } from "node:crypto";
import type { Prisma, ReviewedMailQuota } from "@prisma/client";
import { prisma } from "@/lib/db";
import { decryptJson, encryptJson } from "@/lib/crypto";
import { digest } from "../draft";
import { PILOT_APP_STATUS, PILOT_JOB_ID, PILOT_JOB_URL, PILOT_SOURCE, syntheticEmail } from "../scope";
import { DAILY_RESERVED, DAILY_SOFT_MAX, DEFAULT_GAP_MS, LEASE_MS, MAIL_ACCOUNT, MAX_ATTEMPTS, MONTHLY_RESERVED,
  MONTHLY_SOFT_MAX, SAMPLE_TTL, TRANSPORT_TIMEOUT, delayFromRetryAfter, mailPilotEnabled, mailPilotStopped,
  privateEnvelope, usageSnapshot, type TransportResult } from "./policy";

const ACCOUNT_LOCK = "reviewed-mail-quota:" + MAIL_ACCOUNT;
const dayMs=86_400_000;
const lock=async(tx:Prisma.TransactionClient)=>{
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${ACCOUNT_LOCK}))`;
  const [{now}]=await tx.$queryRaw<Array<{now:Date}>>`SELECT clock_timestamp() AS "now"`;
  if (!(now instanceof Date)||!Number.isFinite(+now)) throw new Error("quota_clock_unavailable");
  return now;
};
const options={maxWait:20_000,timeout:20_000};
const endOfDispatch=(row:ReviewedMailQuota,after:Date)=>({inFlightId:null,inFlightUntil:null,
  nextStartAt:new Date(Math.max(+after,+(row.nextStartAt??after)))});

function assertLocal() { if (!mailPilotEnabled()) throw new Error("mail_pilot_disabled"); }

export async function saveFixtureUsage(raw:unknown,sampledAt:Date) {
  assertLocal();
  return prisma.$transaction(async tx=>{
    const now=await lock(tx);
    const sample=usageSnapshot(raw,sampledAt,now);
    const previous=await tx.reviewedMailQuota.findUnique({where:{account:MAIL_ACCOUNT}});
    if(previous&&previous.sampledAt>=sampledAt) return false;
    await tx.reviewedMailQuota.upsert({where:{account:MAIL_ACCOUNT},update:sample,create:{account:MAIL_ACCOUNT,...sample}});
    return true;
  },options);
}

type Template = "pilot_receipt"|"pilot_critical_probe";
function dedupe(userId:string,event:string,template:Template) {
  return digest(JSON.stringify(["reviewed-mail-v1",MAIL_ACCOUNT,userId,event,template]));
}

async function enqueue(userId:string,email:string,event:string,template:Template) {
  assertLocal();
  const envelope=privateEnvelope.parse({to:email,template});
  const dedupeKey=dedupe(userId,event,template);
  await prisma.reviewedMailOutbox.createMany({data:[{
    userId,account:MAIL_ACCOUNT,dedupeKey,eventRef:event,template,priority:template==="pilot_critical_probe"?0:1,
    encryptedData:encryptJson(envelope),expiresAt:new Date(Date.now()+dayMs),
  }],skipDuplicates:true});
  return prisma.reviewedMailOutbox.findUniqueOrThrow({where:{dedupeKey},select:{id:true,state:true}});
}

// The proven fake ATS receipt is saved first. The consumer can repair a
// missed enqueue from this persisted event without risking the receipt.
export async function enqueueFixtureReceipt(pilotId:string) {
  if(!mailPilotEnabled()) return null;
  const row=await prisma.reviewedApplyPilot.findUnique({where:{id:pilotId},select:{
    state:true,receiptId:true,submittedAt:true,application:{select:{status:true,userId:true,user:{select:{email:true}},
      job:{select:{source:true,url:true,externalId:true}}}},
  }});
  if(!row||row.state!=="submitted"||!row.receiptId?.startsWith("fixture-")||!row.submittedAt||
    row.application.status!==PILOT_APP_STATUS||row.application.job.source!==PILOT_SOURCE||
    row.application.job.url!==PILOT_JOB_URL||row.application.job.externalId!==PILOT_JOB_ID||
    !syntheticEmail(row.application.user.email)) return null;
  return enqueue(row.application.userId,row.application.user.email,pilotId,"pilot_receipt");
}

export async function repairFixtureReceiptOutbox(limit=30) {
  assertLocal();
  const cutoff=new Date(Date.now()-dayMs);
  // Exclude already materialized rows inside SQL, including terminal rows:
  // old terminal receipts must not block newer ones or get leased again.
  const candidates=await prisma.$queryRaw<Array<{id:string}>>`
    SELECT p."id"
      FROM "ReviewedApplyPilot" p
      JOIN "Application" a ON a."id"=p."applicationId"
     WHERE p."state"='submitted' AND p."submittedAt">=${cutoff}
       AND NOT EXISTS (
         SELECT 1 FROM "ReviewedMailOutbox" o
          WHERE o."account"=${MAIL_ACCOUNT} AND o."template"='pilot_receipt'
            AND o."userId"=a."userId" AND o."eventRef"=p."id"
       )
     ORDER BY p."submittedAt",p."id"
     LIMIT ${Math.max(1,Math.min(30,Number.isInteger(limit)?limit:30))}
  `;
  for(const candidate of candidates) await enqueueFixtureReceipt(candidate.id);
  return candidates.length;
}

/** Synthetic-only fixture utility; never an endpoint or a real auth email. */
export async function enqueueCriticalProbe(userId:string,event:string) {
  assertLocal();
  if (!/^[\w-]{1,120}$/.test(event)) throw new Error("probe_id_invalid");
  const user=await prisma.user.findUniqueOrThrow({where:{id:userId},select:{email:true}});
  return enqueue(userId,user.email,event,"pilot_critical_probe");
}

function gapMs(row:ReviewedMailQuota) {
  return Math.max(DEFAULT_GAP_MS, Math.ceil(1100/Math.max(1,row.rateLimit-1)));
}

type Idle = {kind:"idle";reason:"stopped"|"usage_unavailable"|"in_flight"|"cooldown"|"quota_day"|"quota_month"|"empty"};
type Claim={kind:"claim";id:string;attemptId:string;ordinal:number;dedupeKey:string;leaseUntil:Date};
export async function reserveFixtureMail():Promise<Idle|Claim> {
  if(mailPilotStopped()) return {kind:"idle",reason:"stopped"};
  return prisma.$transaction(async tx=>{
    const now=await lock(tx);
    if(mailPilotStopped()) return {kind:"idle",reason:"stopped"} as const;
    let quota=await tx.reviewedMailQuota.findUnique({where:{account:MAIL_ACCOUNT}});
    if (!quota) return {kind:"idle",reason:"usage_unavailable"} as const;
    if(quota.inFlightId&&quota.inFlightUntil) {
      if(quota.inFlightUntil>now) return {kind:"idle",reason:"in_flight"} as const;
      const attempt=await tx.reviewedMailAttempt.findUnique({where:{id:quota.inFlightId}});
      await tx.reviewedMailAttempt.updateMany({where:{id:quota.inFlightId,outcome:"reserved"},data:{outcome:"uncertain",settledAt:now}});
      if(attempt) await tx.reviewedMailOutbox.updateMany({where:{id:attempt.outboxId,state:"dispatching",attempts:attempt.ordinal},
        data:{state:"uncertain",reason:"send_lease_expired",encryptedData:null}});
      quota=await tx.reviewedMailQuota.update({where:{account:MAIL_ACCOUNT},data:endOfDispatch(quota,new Date(+now+gapMs(quota)))});
    }
    await tx.reviewedMailOutbox.updateMany({where:{account:MAIL_ACCOUNT,state:"queued",expiresAt:{lte:now}},
      data:{state:"expired",reason:"message_expired",encryptedData:null}});
    if (quota.sampledAt>now || +now-+quota.sampledAt>=SAMPLE_TTL || quota.dailyResetsAt<=now || quota.monthlyResetsAt<=now) {
      return {kind:"idle",reason:"usage_unavailable"} as const;
    }
    if(quota.nextStartAt && quota.nextStartAt>now) return {kind:"idle",reason:"cooldown"} as const;
    const row=await tx.reviewedMailOutbox.findFirst({where:{account:MAIL_ACCOUNT,state:"queued",expiresAt:{gt:now},
      nextAttemptAt:{lte:now},attempts:{lt:MAX_ATTEMPTS}},orderBy:[{priority:"asc"},{createdAt:"asc"},{id:"asc"}]});
    if(!row) return {kind:"idle",reason:"empty"} as const;
    // Provider count already includes inbound/outbound and older accepted
    // calls. Keep a second of overlap and conservatively reserve older
    // unconfirmed calls from the last 24h/31d. Never refund a reservation.
    const sinceSample=new Date(+quota.sampledAt-1000);
    const reservations=(lookback:number)=>tx.reviewedMailAttempt.count({where:{account:MAIL_ACCOUNT, OR:[
      {reservedAt:{gte:sinceSample}},
      {outcome:{in:["reserved","uncertain"]},reservedAt:{gte:new Date(+now-lookback)}},
    ]}});
    const [day,month]=await Promise.all([reservations(dayMs),reservations(31*dayMs)]);
    const dailyCap=Math.min(DAILY_SOFT_MAX,quota.dailyLimit??DAILY_SOFT_MAX);
    const monthlyCap=Math.min(MONTHLY_SOFT_MAX,quota.monthlyLimit??MONTHLY_SOFT_MAX);
    const optional=row.priority!==0;
    if(quota.dailyUsed+day>=Math.max(0,dailyCap-(optional?DAILY_RESERVED:0))) return {kind:"idle",reason:"quota_day"} as const;
    if(quota.monthlyUsed+month>=Math.max(0,monthlyCap-(optional?MONTHLY_RESERVED:0))) return {kind:"idle",reason:"quota_month"} as const;
    const ordinal=row.attempts+1;
    const update=await tx.reviewedMailOutbox.updateMany({where:{id:row.id,state:"queued",attempts:row.attempts},
      data:{state:"dispatching",attempts:ordinal,reason:null}});
    if(update.count!==1) return {kind:"idle",reason:"empty"} as const;
    const attemptId=randomUUID(),leaseUntil=new Date(+now+LEASE_MS);
    await tx.reviewedMailAttempt.create({data:{id:attemptId,outboxId:row.id,account:MAIL_ACCOUNT,ordinal,reservedAt:now,outcome:"reserved"}});
    await tx.reviewedMailQuota.update({where:{account:MAIL_ACCOUNT},data:{inFlightId:attemptId,inFlightUntil:leaseUntil}});
    return {kind:"claim",id:row.id,attemptId,ordinal,dedupeKey:row.dedupeKey,leaseUntil} as const;
  },options);
}

type Settlement=TransportResult|{kind:"cancelled"};
async function settle(claim:Claim,result:Settlement) {
  assertLocal();
  return prisma.$transaction(async tx=>{
    const now=await lock(tx);
    const quota=await tx.reviewedMailQuota.findUnique({where:{account:MAIL_ACCOUNT}});
    if(quota?.inFlightId!==claim.attemptId) return "uncertain";
    const row=await tx.reviewedMailOutbox.findUnique({where:{id:claim.id}});
    const accepts=result.kind==="accepted"&&/^fixture-email-[\w-]{1,100}$/.test(result.id);
    let status:"accepted"|"failed"|"queued"|"uncertain"="uncertain";
    let reason:string|null="provider_unconfirmed";
    let next=new Date(+now+gapMs(quota));
    let attemptOutcome:"accepted"|"rejected"|"limited"|"uncertain"|"cancelled"="uncertain";
    if(accepts) { status="accepted";reason=null;attemptOutcome="accepted"; }
    else if(result.kind==="limited") {
      const window=result.scope==="day"?quota.dailyResetsAt:result.scope==="month"?quota.monthlyResetsAt:now;
      const delay=delayFromRetryAfter(result.retryAfter??null,now);
      // Very long provider backoffs park the queue instead of shortening them.
      const retryAt=new Date(Math.min(+now+delay,8_000_000_000_000_000));
      next=new Date(Math.max(+next,+window,+retryAt));
      status=claim.ordinal<MAX_ATTEMPTS&&row&&row.expiresAt>next?"queued":"failed";
      reason=`provider_${result.scope}_limited`;attemptOutcome="limited";
    } else if(result.kind==="cancelled") {
      status=claim.ordinal<MAX_ATTEMPTS&&row&&row.expiresAt>next?"queued":"failed";
      reason="stopped_before_transport";attemptOutcome="cancelled";
    } else if(result.kind==="rejected") {
      status="failed";reason="provider_rejected";attemptOutcome="rejected";
    }
    await tx.reviewedMailAttempt.updateMany({where:{id:claim.attemptId,outcome:"reserved"},data:{outcome:attemptOutcome,settledAt:now}});
    await tx.reviewedMailOutbox.updateMany({where:{id:claim.id,state:"dispatching",attempts:claim.ordinal},data:{state:status,reason,
      nextAttemptAt:next,...(status==="queued"?{}:{encryptedData:null}),
      providerId:accepts?result.id:null,acceptedAt:accepts?now:null}});
    await tx.reviewedMailQuota.update({where:{account:MAIL_ACCOUNT},data:endOfDispatch(quota,next)});
    return status;
  },options);
}

export type FixtureTransport=(envelope:{
  to:string;subject:string;text:string;idempotencyKey:string;signal:AbortSignal
})=>Promise<TransportResult>;

// There is no live transport in this module. The only caller uses a fixture
// and is itself limited to local dev/test database plus invalid domains.
export async function drainFixtureMail(transport:FixtureTransport) {
  const claim=await reserveFixtureMail();
  if(claim.kind!=="claim") return claim;
  let result:Settlement={kind:"cancelled"};
  try {
    const [row,quota]=await Promise.all([
      prisma.reviewedMailOutbox.findUnique({where:{id:claim.id},include:{user:{select:{email:true}}}}),
      prisma.reviewedMailQuota.findUnique({where:{account:MAIL_ACCOUNT}}),
    ]);
    if(!mailPilotStopped() && quota?.inFlightId===claim.attemptId && Date.now()+TRANSPORT_TIMEOUT<+claim.leaseUntil &&
      row?.state==="dispatching"&&row.attempts===claim.ordinal&&row.expiresAt>new Date()&&row.encryptedData) {
      const envelope=privateEnvelope.parse(decryptJson(row.encryptedData));
      if(envelope.to!==row.user.email||envelope.template!==row.template) result={kind:"rejected"};
      else {
        const signal=AbortSignal.timeout(TRANSPORT_TIMEOUT);
        let onAbort:()=>void=()=>{};
        try{
          result=await Promise.race([
            transport({to:envelope.to,subject:"LavorAI: notifica di prova",text:"Esito sintetico disponibile nell’app locale. Nessun dato di candidatura incluso.",
              idempotencyKey:`lavorai-review-mail/${claim.dedupeKey}`,signal}),
            new Promise<TransportResult>(resolve=>{onAbort=()=>resolve({kind:"uncertain"});if(signal.aborted)onAbort();else signal.addEventListener("abort",onAbort,{once:true});}),
          ]);
        } finally {signal.removeEventListener("abort",onAbort);}
      }
    }
  } catch { result={kind:"uncertain"}; }
  const state=await settle(claim,result);
  return {kind:"processed",state} as const;
}
