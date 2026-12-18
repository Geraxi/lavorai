import { randomUUID } from "node:crypto";
import type { Prisma, ReviewedApplyPilot } from "@prisma/client";
import { prisma } from "@/lib/db";
import { encryptJson, decryptJson } from "@/lib/crypto";
import { rowToProfile } from "@/lib/cv-profile-types";
import { renderCVPdf } from "@/lib/cv-pdf";
import { digest, editSchema, makeDraft, snapshotDigest, validateSnapshot } from "./draft";
import { PILOT_APP_STATUS, PILOT_APPROVAL_MS, PILOT_DAILY_CAP, PILOT_JOB_ID, PILOT_JOB_URL, PILOT_SOURCE, pilotEnabled, pilotStopped, syntheticEmail } from "./scope";

export class PilotError extends Error {
  constructor(public readonly code: string, public readonly status = 409) { super(code); }
}

const relation = { application: { include: { job: true, user: { select: { email: true } } } } } as const;
type ScopedRow = Prisma.ReviewedApplyPilotGetPayload<{include: typeof relation}>;

function checkScope(row: ScopedRow | null, userId?: string): asserts row is ScopedRow {
  if (!row || (userId && row.application.userId !== userId) || !syntheticEmail(row.application.user.email) ||
    row.application.status !== PILOT_APP_STATUS || row.application.job.source !== PILOT_SOURCE ||
    row.application.job.externalId !== PILOT_JOB_ID || row.application.job.url !== PILOT_JOB_URL) throw new PilotError("not_found", 404);
}

function checkReady(row: ScopedRow, now: Date) {
  const { snapshot, pdf } = readDraft(row);
  const job = row.application.job;
  if (snapshot.job.descriptionDigest !== digest(job.description) || snapshot.job.title !== job.title ||
      snapshot.job.company !== job.company || (job.closedAt && job.closedAt <= now)) throw new PilotError("job_changed");
  return { snapshot, pdf };
}

function checkEnabled() {
  if (pilotStopped()) throw new PilotError("pilot_stopped", 404);
}

export function readDraft(row: Pick<ReviewedApplyPilot, "revision"|"encryptedDraft"|"digest">) {
  const result = validateSnapshot(decryptJson(row.encryptedDraft));
  if (snapshotDigest(result.snapshot, row.revision) !== row.digest) throw new PilotError("draft_integrity");
  return result;
}

const createEvent = (tx: Prisma.TransactionClient, id: string, revision: number, kind: string) =>
  tx.reviewedApplyPilotEvent.create({data: {pilotId:id, revision, kind}});

export async function pilotMatch(userId: string) {
  checkEnabled();
  const [user, job] = await Promise.all([
    prisma.user.findUnique({where:{id:userId}, select:{email:true,cvProfile: true}}),
    prisma.job.findUnique({where:{externalId_source:{externalId:PILOT_JOB_ID,source:PILOT_SOURCE}}}),
  ]);
  if (!user || !syntheticEmail(user.email)) throw new PilotError("not_found",404);
  if (!job || job.url !== PILOT_JOB_URL || !job.company || job.closedAt) return null;
  const row = await prisma.reviewedApplyPilot.findFirst({
    where:{application:{userId,jobId:job.id,status:PILOT_APP_STATUS}},
    select:{id:true, state:true},
  });
  return { title:job.title, company:job.company, description:job.description, hasProfile:!!user.cvProfile, row };
}

export async function createPilotDraft(userId: string) {
  checkEnabled();
  const [user, job] = await Promise.all([
    prisma.user.findUnique({where:{id:userId}, select:{email:true,cvProfile:true}}),
    prisma.job.findUnique({where:{externalId_source:{externalId:PILOT_JOB_ID,source:PILOT_SOURCE}}}),
  ]);
  if (!user || !syntheticEmail(user.email)) throw new PilotError("not_found",404);
  if (!user.cvProfile || user.cvProfile.email !== user.email) throw new PilotError("profile_required");
  if (!job || job.url !== PILOT_JOB_URL || job.closedAt || !job.company) throw new PilotError("job_unavailable");
  const existing = await prisma.reviewedApplyPilot.findFirst({
    where:{application:{userId,jobId:job.id,status:PILOT_APP_STATUS}}, select:{id:true},
  });
  if (existing) return existing;
  const snapshot = await makeDraft(rowToProfile(user.cvProfile), {title:job.title,company:job.company,description:job.description},
    profile => renderCVPdf(profile, "it"));
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${"reviewed-pilot:" + userId}))`;
    const found = await tx.reviewedApplyPilot.findFirst({
      where:{application:{userId,jobId:job.id,status:PILOT_APP_STATUS}}, select:{id:true},
    });
    if (found) return found;
    const application = await tx.application.create({data:{ userId, jobId:job.id, portal:"pilot_fixture", status:PILOT_APP_STATUS }, select:{id:true}});
    const row = await tx.reviewedApplyPilot.create({data:{applicationId:application.id, encryptedDraft:encryptJson(snapshot), digest:snapshotDigest(snapshot,1)},select:{id:true}});
    await createEvent(tx,row.id,1,"draft_created");
    return row;
  });
}

export async function getOwnedDraft(userId:string,id:string) {
  checkEnabled();
  const row = await prisma.reviewedApplyPilot.findFirst({where:{id,application:{userId}},include:relation});
  checkScope(row,userId);
  return row;
}

export async function editPilotDraft(userId:string,id:string,revision:number,givenDigest:string, input:unknown) {
  const changes = editSchema.parse(input);
  const row = await getOwnedDraft(userId,id);
  const { snapshot } = checkReady(row,new Date());
  const changed = {...snapshot,...changes};
  const next = revision + 1;
  return prisma.$transaction(async tx => {
    const result = await tx.reviewedApplyPilot.updateMany({
      where:{id, revision, digest:givenDigest, state:{in:["draft","approved"]}, claimedAt:null},
      data:{revision:next,digest:snapshotDigest(changed,next),encryptedDraft:encryptJson(changed),state:"draft",
        approvedAt:null,expiresAt:null,failure:null},
    });
    if (result.count !== 1) throw new PilotError("revision_changed");
    await createEvent(tx,id,next,"draft_edited");
  });
}

export async function approvePilotDraft(userId:string,id:string,revision:number,reviewedDigest:string) {
  checkEnabled();
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${"reviewed-pilot:" + userId}))`;
    const row = await tx.reviewedApplyPilot.findFirst({where:{id,application:{userId}},include:relation});
    checkScope(row,userId);
    if (row.digest !== reviewedDigest || row.revision !== revision || row.state !== "draft") throw new PilotError("revision_changed");
    const now = new Date();
    const {snapshot} = checkReady(row,now);
    if (!snapshot.answer) throw new PilotError("required_answer");
    const count = await tx.reviewedApplyPilot.count({where:{application:{userId},id:{not:id},state:{in:["approved","claimed","transmitting","submitted"]},
      approvedAt:{gte:new Date(now.toISOString().slice(0,10) + "T00:00:00Z")}}});
    if (count >= PILOT_DAILY_CAP) throw new PilotError("daily_cap");
    const changed = await tx.reviewedApplyPilot.updateMany({where:{id,revision,digest:reviewedDigest,state:"draft",claimedAt:null},
      data:{state:"approved",approvedAt:now,expiresAt:new Date(+now+PILOT_APPROVAL_MS)}});
    if (changed.count !== 1) throw new PilotError("revision_changed");
    await createEvent(tx,id,revision,"approved");
  });
}

export async function revokePilotDraft(userId:string,id:string,revision:number,reviewedDigest:string) {
  await getOwnedDraft(userId,id);
  return prisma.$transaction(async tx => {
    const result = await tx.reviewedApplyPilot.updateMany({where:{id,revision,digest:reviewedDigest,state:{in:["draft","approved","claimed","needs_user_input"]}},
      data:{state:"blocked",failure:"owner_revoked",claimToken:null}});
    if (result.count !== 1) throw new PilotError("revocation_too_late");
    await createEvent(tx,id,revision,"revoked");
  });
}

export async function claimPilotDraft(id:string) {
  checkEnabled();
  const claimToken = randomUUID();
  return prisma.$transaction(async tx => {
    const row = await tx.reviewedApplyPilot.findUnique({where:{id},include:relation});
    checkScope(row);
    if (row.state !== "approved") return null;
    const now = new Date();
    const failure = !row.expiresAt || row.expiresAt <= now ? "approval_expired"
      : (()=>{try { checkReady(row,now); return null; } catch { return "job_or_draft_changed"; }})();
    if (failure) {
      const result = await tx.reviewedApplyPilot.updateMany({where:{id,state:"approved",revision:row.revision,digest:row.digest},
        data:{state:"expired", failure}});
      if (result.count === 1) await createEvent(tx,id,row.revision,"expired");
      return null;
    }
    const result = await tx.reviewedApplyPilot.updateMany({where:{id,state:"approved",revision:row.revision,digest:row.digest,claimedAt:null,expiresAt:{gt:now}},
      data:{state:"claimed",claimToken,claimedAt:now}});
    if (result.count !== 1) return null;
    await createEvent(tx,id,row.revision,"claimed");
    return {row,claimToken};
  });
}

export async function canUseClaim(id:string,token:string,expectedDigest:string) {
  if (pilotStopped()) return false;
  const row = await prisma.reviewedApplyPilot.findUnique({where:{id},include:relation});
  try {
    checkScope(row);
    const now = new Date();
    if (row.state !== "claimed" || row.claimToken !== token || row.digest !== expectedDigest || !row.expiresAt || row.expiresAt <= now) return false;
    return !!checkReady(row,now).snapshot.answer;
  } catch { return false; }
}

export async function beginTransmit(id:string,token:string,expectedDigest:string,revision:number) {
  if (!await canUseClaim(id,token,expectedDigest) || pilotStopped()) return false;
  return prisma.$transaction(async tx => {
    const claim = await tx.reviewedApplyPilot.findUnique({where:{id},select:{application:{select:{userId:true}}}});
    if (!claim) return false;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${"reviewed-pilot:" + claim.application.userId}))`;
    const now = new Date();
    const row = await tx.reviewedApplyPilot.findUnique({where:{id},include:relation});
    try {
      checkScope(row);
      if (!checkReady(row,now).snapshot.answer) return false;
    } catch { return false; }
    const attempts = await tx.reviewedApplyPilot.count({where:{id:{not:id},application:{userId:row.application.userId},
      transmitAt:{gte:new Date(now.toISOString().slice(0,10) + "T00:00:00Z")}}});
    if (attempts >= PILOT_DAILY_CAP || pilotStopped()) return false;
    const result = await tx.reviewedApplyPilot.updateMany({where:{id,state:"claimed",claimToken:token,digest:expectedDigest,revision,
      expiresAt:{gt:now},transmitAt:null},data:{state:"transmitting",transmitAt:now}});
    if (result.count !== 1) return false;
    await createEvent(tx,id,revision,"transmit_started");
    return true;
  });
}

type EndState = "submitted"|"needs_user_input"|"blocked"|"expired"|"duplicate"|"failed";
export async function finishPilot(id:string,token:string,revision:number,result:{state:EndState;failure?:string;receiptId?:string}) {
  // Persist the outcome of an already-started operation even after a stop.
  if (!pilotEnabled()) throw new PilotError("pilot_disabled",404);
  return prisma.$transaction(async tx => {
    const changed = await tx.reviewedApplyPilot.updateMany({
      where:{id,claimToken:token,revision,state:result.state==="submitted" ? "transmitting" : {in:["transmitting","claimed"]}},
      data:{state:result.state,claimToken:null,failure:result.failure??null,
        receiptId:result.receiptId??null,submittedAt:result.state==="submitted"?new Date():null},
    });
    if (changed.count === 1) await createEvent(tx,id,revision,result.state);
    return changed.count === 1;
  });
}
