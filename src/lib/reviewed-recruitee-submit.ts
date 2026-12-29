import { createHash } from "node:crypto";
import { approvePacket, digest, type AssistedPacket, type ReviewedSendData, type ReviewedFormSpec } from "./assisted-packet";
import { canonicalRecruiteeOffer } from "./recruitee-form-capability";
import { providerPolicy } from "./application-provider-policy";
import { verifySubmissionResponse } from "./portal-adapters/submission-proof";
import { type VerifiedSubmissionReceipt } from "./submission-receipt";

/** Separate switch for the reviewed, per-application send path. The existing
 * restricted-provider deployment hold is deliberately not relaxed. */
export function reviewedRecruiteeSubmitEnabled(env: Record<string,string|undefined> = process.env) {
  const enabled=env.ASSISTED_RECRUITEE_DIRECT_SUBMIT_ENABLED;
  return (enabled===undefined||enabled==='true') && !providerPolicy(env).restricted
    && env.PORTAL_SUBMIT_ENABLED!=='false' && (!env.PORTAL_SUBMIT_DRY_RUN || env.PORTAL_SUBMIT_DRY_RUN==='false');
}
const MAX_CV=8*1024*1024;
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
function docMime(filename:string,bytes:Uint8Array):ReviewedSendData['cvMime'] {
  if(!bytes.length||bytes.length>MAX_CV||/[\r\n/\\]/.test(filename))throw Error('document_unavailable');
  const b=Buffer.from(bytes);
  if(/\.pdf$/i.test(filename)&&b.subarray(0,5).toString()==='%PDF-')return 'application/pdf';
  if(/\.docx$/i.test(filename)&&b.subarray(0,4).equals(Buffer.from([0x50,0x4b,0x03,0x04])))return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  throw Error('document_format_unsupported');
}
export function attachReviewedSend(packet:AssistedPacket, input:{name:unknown;phone:unknown;email:string;cvName:string;bytes:Uint8Array}):AssistedPacket {
  if(packet.state!=='draft'||!packet.directForm||input.cvName!==packet.cvName)throw Error('direct_review_unavailable');
  if(typeof input.name!=='string'||input.name.trim().length<2||input.name.trim().length>180||/[\r\n\x00]/.test(input.name)||!/^\S+@\S+\.\S+$/.test(input.email))throw Error('contact_invalid');
  if(typeof input.phone!=='string')throw Error('contact_invalid');
  const phone=input.phone.trim();
  if(phone&&(!/^[+\d][\d +().-]{5,39}$/.test(phone)||packet.directForm.phone==='disabled')||!phone&&packet.directForm.phone==='required')throw Error('contact_invalid');
  if(packet.directForm.cover==='disabled'&&packet.cover)throw Error('form_changed');
  if(packet.cover.length>5000)throw Error('cover_too_long');
  const cvMime=docMime(input.cvName,input.bytes);
  return {...packet,reviewedSend:{name:input.name.trim(),email:input.email.trim(),phone,cvMime,cvSha256:sha(input.bytes),cvSize:input.bytes.length}};
}
export function approveReviewedSend(packet:AssistedPacket,expectedDigest:string,fresh:{formHash:string;directForm?:ReviewedFormSpec}, bytes:Uint8Array,verifiedEmail:string,now=new Date()):AssistedPacket {
  if(!packet.directForm||!packet.reviewedSend||!fresh.directForm||digest(packet.directForm)!==digest(fresh.directForm))throw Error('form_changed');
  const reviewed=packet.reviewedSend;
  if(reviewed.email!==verifiedEmail||reviewed.cvSha256!==sha(bytes)||reviewed.cvSize!==bytes.length||reviewed.cvMime!==docMime(packet.cvName,bytes))throw Error('review_changed');
  const approved=approvePacket(packet,expectedDigest,fresh.formHash,now);
  return {...approved,state:'sending'};
}
export type ReviewedTransportResult={kind:'accepted';receipt:VerifiedSubmissionReceipt}|{kind:'rejected'|'unconfirmed'|'blocked'};
/** Transport consumes the immutable, already approved packet, no AI or
 * candidate fact inference. Callers must reserve and fence before POST. */
export async function transmitReviewedRecruitee(packet:AssistedPacket,bytes:Uint8Array,beforeSubmit:()=>Promise<boolean>,fetcher:typeof fetch=fetch):Promise<ReviewedTransportResult>{
  const canonical=canonicalRecruiteeOffer(packet.url), reviewed=packet.reviewedSend;
  if(!canonical||packet.state!=='sending'||!reviewed||!packet.directForm||!packet.approvedAt||reviewed.cvSha256!==sha(bytes)||reviewed.cvSize!==bytes.length)return {kind:'blocked'};
  const fd=new FormData();fd.set('candidate[name]',reviewed.name);fd.set('candidate[email]',reviewed.email);
  if(reviewed.phone)fd.set('candidate[phone]',reviewed.phone);
  if(packet.cover)fd.set('candidate[cover_letter]',packet.cover);
  fd.set('candidate[referrer]','LavorAI');fd.set('candidate[cv]',new Blob([new Uint8Array(bytes)],{type:reviewed.cvMime}),packet.cvName);
  let i=0;
  for(const field of packet.directForm.questions){const value=packet.answers[field.id];if(!value)continue;const prefix=`candidate[open_question_answers_attributes][${i++}]`;
    fd.set(`${prefix}[open_question_id]`,field.id);
    if(field.kind==='boolean'){if(value!=='Yes'&&value!=='No')return {kind:'blocked'};fd.set(`${prefix}[flag]`,String(value==='Yes'));}
    else fd.set(`${prefix}[content]`,value);
  }
  if(!await beforeSubmit().catch(()=>false))return {kind:'blocked'};
  const u=new URL(canonical), endpoint=`${u.origin}/api/offers/${encodeURIComponent(u.pathname.split('/')[2])}/candidates`;
  try{
    const r=await fetcher(endpoint,{method:'POST',headers:{Accept:'application/json'},body:fd,redirect:'error',signal:AbortSignal.timeout(30_000)});
    const body=await r.text().catch(()=>null);
    const proof=verifySubmissionResponse('recruitee',canonical,{url:endpoint,method:'POST',postData:null,status:r.status,body});
    if(proof.receipt)return {kind:'accepted',receipt:proof.receipt};
    let errors:unknown;try{errors=JSON.parse(body??'null')?.errors;}catch{}
    if(proof.rejected&&r.status===422&&errors&&typeof errors==='object'&&Object.keys(errors).length)return {kind:'rejected'};
    return {kind:'unconfirmed'};
  }catch{return {kind:'unconfirmed'};}
}
