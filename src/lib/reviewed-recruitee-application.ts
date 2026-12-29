import type { Prisma, PrismaClient } from '@prisma/client';
import { applicationsPaused } from './application-pause';
import { providerApplicationAllowed, providerChannelAllowed } from './application-provider-policy';
import { canonicalRecruiteeOffer } from './recruitee-form-capability';
import { applicationRolloutConfig, rolloutApplicationIneligibility } from './application-rollout';
import { assistedReviewEnabled } from './assisted-review-feature';
import { assistedOpportunity } from './assisted-opportunity';
import { readAssistedForm, type AssistedPacket } from './assisted-packet';
import { approveReviewedSend, reviewedRecruiteeSubmitEnabled, transmitReviewedRecruitee } from './reviewed-recruitee-submit';
import { parsePreferenceList } from './auto-apply-preferences';
import { dailyApplicationLimit, effectiveTier, getLimits, hasPaidOrTrialApplicationAccess } from './billing';
import { countDailyCapUsage, monthlyQuotaUsageWhere } from './daily-application-cap';
import { monthlyQuotaSince } from './admin-user-actions';
import { reserveSubmissionBudget, submissionSubjectKey } from './application-submission-budget';
import { canonicalPostingKey } from './posting-key';
import { titleMatchesAnyRole } from './role-match';
import { portalProof, submittedWithProof } from './proof-of-send';
import { parseVerifiedSubmissionReceipt, receiptJobId } from './submission-receipt';
import { readUserFile } from './storage';

// A fresh explicit owner action, never invoked by cron, self-heal or the
// ordinary queue. A crash after the reservation remains uncertain forever,
// rather than automatically retrying a possible external submission.
const channel='portal_recruitee';
type Row=Prisma.ApplicationGetPayload<{include:{job:true}}>;
const enabled=()=>assistedReviewEnabled()&&reviewedRecruiteeSubmitEnabled()&&!applicationsPaused()&&applicationRolloutConfig().enabled&&providerChannelAllowed(channel);

async function validateCurrent(tx:Prisma.TransactionClient,owner:string,row:Row,packet:AssistedPacket,alreadyReserved=false){
  if(!enabled()||!providerApplicationAllowed(row)||rolloutApplicationIneligibility({...row,consentGrantedAt:packet.approvedAt?new Date(packet.approvedAt):null}))throw Error('direct_review_unavailable');
  const u=await tx.user.findUnique({where:{id:owner},omit:{productTourSeenAt:true},include:{preferences:true,applicationSessions:{select:{title:true,label:true,status:true,completedAt:true,sentCount:true,targetCount:true}}}});
  const p=u?.preferences;
  if(!u||!p||u.suspendedAt||!u.emailVerified||!u.privacyConsentAt||!hasPaidOrTrialApplicationAccess(u)||u.subscriptionStatus==='paused'||u.pausedUntil&&u.pausedUntil>new Date()||!['auto','hybrid','manual'].includes(p.autoApplyMode)||u.email!==packet.reviewedSend?.email)throw Error('account_action_required');
  const job=await tx.job.findUnique({where:{id:row.jobId}});
  if(!job||job.url!==row.job.url||job.externalId!==row.job.externalId||!assistedOpportunity(job,{...p,roles:parsePreferenceList(p.rolesJson)??[],locations:parsePreferenceList(p.locationsJson)??[],seniority:u.seniority,avoidCompanies:u.avoidCompanies}))throw Error('job_not_eligible');
  const rounds=u.applicationSessions.filter(s=>titleMatchesAnyRole(job.title,[s.title??s.label],u.seniority));
  if(rounds.length&&!rounds.some(s=>['active','auto'].includes(s.status)&&!s.completedAt&&s.sentCount<s.targetCount))throw Error('session_inactive');
  if(await tx.jobDismissal.findUnique({where:{userId_jobId:{userId:owner,jobId:job.id}}}))throw Error('job_not_eligible');
  if(!await tx.cVDocument.findFirst({where:{id:packet.cvId,userId:owner,originalFilename:packet.cvName},select:{id:true}}))throw Error('document_unavailable');
  const canonical=canonicalPostingKey(job.url);
  const siblings=await tx.application.findMany({where:{userId:owner,id:{not:row.id}},select:{jobId:true,job:{select:{url:true}}}});
  if(!canonical||siblings.some(a=>a.jobId===row.jobId||canonicalPostingKey(a.job.url)===canonical))throw Error('existing_application');
  // Also check reservations for duplicate imports whose application was deleted.
  const duplicateJobs=await tx.job.findMany({where:{id:{not:row.jobId},url:{startsWith:new URL(job.url).origin,mode:'insensitive'}},select:{id:true,url:true}});
  const otherKeys=duplicateJobs.filter(j=>canonicalPostingKey(j.url)===canonical).map(j=>submissionSubjectKey(owner,j.id));
  if(otherKeys.length&&await tx.applicationSubmissionReservation.findFirst({where:{subjectKey:{in:otherKeys}},select:{id:true}}))throw Error('existing_application');
  const daily=await countDailyCapUsage(tx,owner);if(alreadyReserved?daily>dailyApplicationLimit(u,p.dailyCap):daily>=dailyApplicationLimit(u,p.dailyCap))throw Error('daily_cap');
  const monthly=await tx.application.count({where:{...monthlyQuotaUsageWhere(owner,monthlyQuotaSince(u.quotaResetAt)),id:{not:row.id}}});
  if(monthly>=getLimits(effectiveTier(u)).monthlyApplications)throw Error('monthly_quota');
  return u;
}

export async function submitReviewedApplication(db:PrismaClient,owner:string,row:Row,packet:AssistedPacket, reviewDigest:string, deps:{readForm?:typeof readAssistedForm;readFile?:typeof readUserFile;fetcher?:typeof fetch}={}){
  if(!enabled()||!canonicalRecruiteeOffer(packet.url)||canonicalRecruiteeOffer(packet.url)!==canonicalRecruiteeOffer(row.job.url)||row.userId!==owner||row.portal!=='assisted_recruitee'||row.status!=='assisted_draft'||row.submitConfirmation!=='NOT_SUBMITTED'||row.consentGrantedAt||row.submitStartedAt||row.submittedAt||row.submittedVia||row.submissionReceiptJson||row.outboundSubmissionJson||row.submitClickPerformedAt||row.completedAt||row.sentProofRef||row.answersUsedJson||row.canaryLog||row.retryCount!==0||row.userStatus||row.viewedAt||row.lastReplyAt||row.replyCount)throw Error('direct_review_unavailable');
  const u=await db.user.findUnique({where:{id:owner},select:{email:true,emailVerified:true}});if(!u?.emailVerified)throw Error('account_action_required');
  const cv=await db.cVDocument.findFirst({where:{id:packet.cvId,userId:owner,originalFilename:packet.cvName},select:{storagePath:true}});if(!cv)throw Error('document_unavailable');
  const fresh=await (deps.readForm??readAssistedForm)(row.job.url,row.job.externalId);
  const bytes=new Uint8Array(await (deps.readFile??readUserFile)(cv.storagePath));
  const approved=approveReviewedSend(packet,reviewDigest,fresh,bytes,u.email);
  const at=new Date(approved.approvedAt!), frozen=JSON.stringify(approved);
  const attempt={applicationId:row.id,subjectKey:submissionSubjectKey(owner,row.jobId),attemptStartedAt:at,channel};
  await db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${owner}))`;
    await validateCurrent(tx,owner,row,approved);
    const budget=await reserveSubmissionBudget(tx,attempt,'begin');if(budget)throw Error(budget);
    const updated=await tx.application.updateMany({where:{id:row.id,userId:owner,status:'assisted_draft',submitConfirmation:'NOT_SUBMITTED',suggestionsJson:row.suggestionsJson,consentGrantedAt:null,submittedAt:null,submittedVia:null,submitStartedAt:null,submissionReceiptJson:null,outboundSubmissionJson:null,submitClickPerformedAt:null},data:{status:'assisted_unconfirmed',submitConfirmation:'SUBMISSION_STARTED',sendStatus:'needs_user',sendFailureReason:'reviewed_send_in_progress',suggestionsJson:frozen,consentGrantedAt:at,submitStartedAt:at,startedAt:at,errorMessage:'Invio in verifica: non ripetere la candidatura.'}});
    if(updated.count!==1)throw Error('review_changed');
  });
  const result=await transmitReviewedRecruitee(approved,bytes,()=>db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${owner}))`;
    const current=await tx.application.findFirst({where:{id:row.id,userId:owner,status:'assisted_unconfirmed',submitConfirmation:'SUBMISSION_STARTED',suggestionsJson:frozen,submitStartedAt:at},include:{job:true}});
    if(!current||current.submittedAt||current.submittedVia||current.userStatus||current.viewedAt||current.lastReplyAt||current.replyCount)return false;
    await validateCurrent(tx,owner,current,approved,true);
    return !await reserveSubmissionBudget(tx,attempt,'recheck');
  },{timeout:5000}),deps.fetcher);
  const receipt=result.kind==='accepted'?parseVerifiedSubmissionReceipt(JSON.stringify(result.receipt),channel):null;
  const proof=portalProof({receipt});
  const success=!!receipt&&!!proof&&receipt.provider==='recruitee'&&receipt.kind==='http'&&new URL(receipt.endpoint!).origin===new URL(row.job.url).origin&&receipt.jobId===receiptJobId('recruitee',row.job.url)&&Date.parse(receipt.capturedAt)>=+at&&Date.parse(receipt.capturedAt)<=Date.now()+60_000;
  const final:AssistedPacket={...approved,state:success?'submitted':result.kind==='rejected'||result.kind==='blocked'?'rejected':'unconfirmed'};
  const completedAt=new Date();
  const updated=await db.application.updateMany({where:{id:row.id,userId:owner,status:'assisted_unconfirmed',suggestionsJson:frozen,submitStartedAt:at,submitConfirmation:'SUBMISSION_STARTED',submittedAt:null},data:{suggestionsJson:JSON.stringify(final),completedAt,
    ...(success?{status:'success',submitConfirmation:`DETECTED_HTTP_${receipt!.httpStatus}`,submittedVia:channel,submittedAt:completedAt,submissionReceiptJson:JSON.stringify(receipt),...submittedWithProof(proof!,completedAt),coverLetterText:approved.cover,answersUsedJson:JSON.stringify(approved.questions.filter(q=>approved.answers[q.id]).map(q=>({label:q.label,answer:approved.answers[q.id],source:'user'}))),errorMessage:null}:
    {status:'assisted_unconfirmed',submitConfirmation:result.kind==='blocked'?'NOT_SUBMITTED':result.kind==='rejected'?'REJECTED_NOT_SENT':'UNCONFIRMED',sendStatus:'needs_user',sendFailureReason:result.kind==='blocked'?'reviewed_send_blocked':result.kind==='rejected'?'reviewed_send_rejected':'reviewed_send_unconfirmed',errorMessage:result.kind==='blocked'?'Invio bloccato prima della trasmissione. Nessun nuovo tentativo automatico.':result.kind==='rejected'?'Modulo rifiutato dal portale. Nessuna ricezione confermata.':'Esito invio non verificato. Non ripetere automaticamente.'})}});
  if(updated.count!==1)throw Error('outcome_unconfirmed');
  return {packet:final,status:success?'success':'assisted_unconfirmed',receipt:success?receipt:null};
}
