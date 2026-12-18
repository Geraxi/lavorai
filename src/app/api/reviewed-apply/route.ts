import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { editSchema } from "@/lib/reviewed-apply/draft";
import { pilotStopped } from "@/lib/reviewed-apply/scope";
import { PilotError, approvePilotDraft, createPilotDraft, editPilotDraft, getOwnedDraft, readDraft, revokePilotDraft } from "@/lib/reviewed-apply/store";

export const runtime = "nodejs";
const version = { id:z.string().min(1).max(64), revision:z.number().int().positive(), digest:z.string().regex(/^[a-f0-9]{64}$/) };
const commands=z.discriminatedUnion("action",[
  z.object({action:z.literal("create")}).strict(),
  z.object({action:z.literal("approve"),...version}).strict(),
  z.object({action:z.literal("revoke"),...version}).strict(),
  z.object({action:z.literal("edit"),...version,changes:editSchema}).strict(),
]);

const error=(code:string,status:number)=>NextResponse.json({error:code},{status,headers:{"Cache-Control":"no-store"}});
function failure(cause:unknown) {
  return cause instanceof PilotError ? error(cause.code,cause.status) : error("pilot_request_failed",500);
}

export async function GET(request:Request) {
  if (pilotStopped()) return error("not_found",404);
  const session=await auth(), userId=session?.user?.id;
  if (!userId) return error("unauthenticated",401);
  const id=new URL(request.url).searchParams.get("document");
  if (!id || id.length>64) return error("not_found",404);
  try {
    const {pdf}=readDraft(await getOwnedDraft(userId,id));
    return new Response(new Uint8Array(pdf),{headers:{"Content-Type":"application/pdf","Cache-Control":"private, no-store",
      "Content-Disposition":'inline; filename="CV-revisione.pdf"',"X-Content-Type-Options":"nosniff"}});
  } catch (e) { return failure(e); }
}

export async function POST(request:Request) {
  if (pilotStopped()) return error("not_found",404);
  if (request.headers.get("origin") !== new URL(request.url).origin) return error("origin_invalid",403);
  const session=await auth(), userId=session?.user?.id;
  if (!userId) return error("unauthenticated",401);
  const raw=await request.text();
  if (raw.length>8_192) return error("invalid_request",413);
  let input;
  try { input=commands.safeParse(JSON.parse(raw)); } catch { return error("invalid_request",400); }
  if (!input.success) return error("invalid_request",400);
  const cmd=input.data;
  try {
    if (cmd.action==="create") return NextResponse.json(await createPilotDraft(userId),{status:201});
    if (cmd.action==="approve") await approvePilotDraft(userId,cmd.id,cmd.revision,cmd.digest);
    if (cmd.action==="revoke") await revokePilotDraft(userId,cmd.id,cmd.revision,cmd.digest);
    if (cmd.action==="edit") await editPilotDraft(userId,cmd.id,cmd.revision,cmd.digest,cmd.changes);
    return NextResponse.json({ok:true});
  } catch (e) { return failure(e); }
}
