import { z } from "zod";
import { pilotEnabled, pilotStopped, syntheticEmail } from "../scope";

export const MAIL_ACCOUNT = "reviewed-pilot-resend-fixture";
export const MAX_ATTEMPTS = 3;
export const TRANSPORT_TIMEOUT = 8_000;
export const LEASE_MS = 15_000;
export const SAMPLE_TTL = 5 * 60_000;
// Self-imposed caps still apply on plans where a provider limit is null.
export const DAILY_SOFT_MAX = 95;
export const MONTHLY_SOFT_MAX = 2900;
export const DAILY_RESERVED = 25;
export const MONTHLY_RESERVED = 100;
export const DEFAULT_GAP_MS = 250;

export function mailPilotEnabled(env = process.env) {
  return pilotEnabled(env) && env.APPROVED_APPLY_MAIL_PILOT === "true";
}
export function mailPilotStopped(env = process.env) {
  return !mailPilotEnabled(env)||pilotStopped(env)||env.APPROVED_APPLY_MAIL_STOP==="true";
}

const windowSchema=z.object({
  used:z.number().int().min(0).max(10_000_000),
  sent:z.number().int().min(0).max(10_000_000),
  received:z.number().int().min(0).max(10_000_000),
  limit:z.number().int().positive().max(10_000_000).nullable(),
  resets_at:z.string().datetime({offset:true}),
}).refine(value=>value.used>=value.sent+value.received,"combined_quota_required");

export const usageSchema=z.object({
  object:z.literal("usage"),
  emails:z.object({daily:windowSchema,monthly:windowSchema}),
  rate_limit:z.object({limit:z.number().int().min(1).max(100_000)}),
});

export function usageSnapshot(raw:unknown, sampledAt:Date, now:Date) {
  const snapshot=usageSchema.parse(raw);
  if (!Number.isFinite(+sampledAt)||sampledAt>now||+now-+sampledAt>=SAMPLE_TTL) throw new Error("usage_sample_invalid");
  const {daily,monthly}=snapshot.emails;
  const dailyResetsAt=new Date(daily.resets_at),monthlyResetsAt=new Date(monthly.resets_at);
  if (dailyResetsAt<=now||monthlyResetsAt<=now||monthlyResetsAt<dailyResetsAt) throw new Error("usage_window_invalid");
  return {sampledAt,dailyUsed:daily.used,dailyLimit:daily.limit,dailyResetsAt,monthlyUsed:monthly.used,monthlyLimit:monthly.limit,monthlyResetsAt,rateLimit:snapshot.rate_limit.limit};
}

export const privateEnvelope=z.object({
  to:z.string().max(160).refine(syntheticEmail),
  template:z.enum(["pilot_receipt","pilot_critical_probe"]),
}).strict();

export function delayFromRetryAfter(value:string|null,now:Date,fallback=1_000):number {
  if (!value) return fallback;
  const trimmed=value.trim();
  const ms=/^\d+(?:\.\d+)?$/.test(trimmed) ? Number(trimmed)*1000 : Date.parse(trimmed)-+now;
  return Number.isFinite(ms)&&ms>0 ? Math.max(fallback,Math.ceil(ms)) : fallback;
}

export type TransportResult=
  {kind:"accepted";id:string} |
  {kind:"limited";scope:"rate"|"day"|"month";retryAfter?:string|null} |
  {kind:"rejected"} |
  {kind:"uncertain"};

export function classifyResendResponse(status:number,body:unknown,retryAfter:string|null):TransportResult {
  const record=body&&typeof body==="object"&&!Array.isArray(body)?body as Record<string,unknown>:{};
  if(status>=200&&status<300) {
    return typeof record.id==="string"&&/^[\w-]{1,120}$/.test(record.id)&&!record.error
      ? {kind:"accepted",id:record.id} : {kind:"uncertain"};
  }
  if(status===429) {
    if (record.name==="rate_limit_exceeded") return {kind:"limited",scope:"rate",retryAfter};
    if (record.name==="daily_quota_exceeded") return {kind:"limited",scope:"day",retryAfter};
    if (record.name==="monthly_quota_exceeded") return {kind:"limited",scope:"month",retryAfter};
    return {kind:"uncertain"};
  }
  // 409/408 and all transport/5xx failures may be ambiguous. A second send
  // is never attempted here, even with a provider idempotency key.
  if ([400,401,403,404,422].includes(status)) return {kind:"rejected"};
  return {kind:"uncertain"};
}
