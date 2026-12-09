import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";
import { createServer, request as rawRequest } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { encode, decode } from "next-auth/jwt";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { localPilotDb,pilotEnabled,PILOT_APP_STATUS } from "../src/lib/reviewed-apply/scope";

async function main() {
  const url=process.env.REVIEWED_PILOT_TEST_DATABASE_URL;
  assert.ok(url && localPilotDb(url) && new URL(url).pathname==="/lavorai_approved_pilot_test","Require a disposable loopback test database");
  const inherited={PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR};
  for (const key of Object.keys(process.env)) delete process.env[key];
  const base="http://127.0.0.1:3086", authSecret="synthetic-local-review-e2e-secret-32-characters";
  Object.assign(process.env,Object.fromEntries(Object.entries(inherited).filter(([,v])=>v!==undefined)),{
    DATABASE_URL:url,DIRECT_URL:url,NODE_ENV:"test",APPROVED_APPLY_PILOT:"true",APP_ENCRYPTION_KEY:"local-fixture-private-materials-key-32-chars",
    AUTH_SECRET:authSecret,AUTH_URL:base,NEXTAUTH_URL:base,AUTH_TRUST_HOST:"true",NEXT_TELEMETRY_DISABLED:"1",
  });
  assert.equal(pilotEnabled({...process.env,NODE_ENV:"production"}),false);
  assert.equal(pilotEnabled({...process.env,DATABASE_URL:"postgresql://remote.test/lavorai_approved_pilot_test"}),false);
  assert.equal(pilotEnabled({...process.env,VERCEL:"1"}),false);
  const withRemoteOverride = new URL(url);
  withRemoteOverride.searchParams.set("host","remote.test");
  assert.equal(localPilotDb(withRemoteOverride.href),false);
  const withMalformedLimit = new URL(url);
  withMalformedLimit.searchParams.set("connection_limit","16?host=remote.test");
  assert.equal(localPilotDb(withMalformedLimit.href),false);
  const withValidLimit = new URL(url);
  withValidLimit.searchParams.set("connection_limit","16");
  assert.equal(localPilotDb(withValidLimit.href),true);

  const {prisma}=await import("../src/lib/db");
  const existing=await prisma.$queryRaw<Array<{count:bigint}>>`SELECT count(*) FROM pg_tables WHERE schemaname='public'`;
  assert.equal(Number(existing[0].count),0,"Refuse nonempty database");
  execFileSync(process.execPath,["node_modules/prisma/build/index.js","db","push","--skip-generate"],{stdio:"inherit"});
  await prisma.$executeRawUnsafe('DROP TABLE "ReviewedApplyPilotEvent"');
  await prisma.$executeRawUnsafe('DROP TABLE "ReviewedApplyPilot"');
  for(const sql of readFileSync("prisma/migrations/20261209090000_reviewed_apply_pilot/migration.sql","utf8").split(";").filter(s=>s.trim())) await prisma.$executeRawUnsafe(sql);
  const {seedPilot}=await import("./seed-reviewed-apply-pilot");
  const {createPilotDraft,editPilotDraft,approvePilotDraft,revokePilotDraft,readDraft,claimPilotDraft,beginTransmit}=await import("../src/lib/reviewed-apply/store");
  const {runGreenhouseFixture}=await import("../src/lib/reviewed-apply/greenhouse-fixture");
  const user=await seedPilot("pilot-e2e@example.invalid");
  const other=await seedPilot("pilot-other@example.invalid");
  const secretNumber="TEST FILE - NO REAL WORLD APPLICATION";
  const get=(id:string)=>prisma.reviewedApplyPilot.findUniqueOrThrow({where:{id}});
  const userCookie=async(id:string,email:string)=>"authjs.session-token="+await encode({
    secret:authSecret,salt:"authjs.session-token",token:{sub:id,email,tier:"pro"},maxAge:3600,
  });

  // Exercise the real Next route handlers over loopback HTTP. Only the
  // framework request context is replaced; Auth.js still signs/verifies the
  // synthetic JWT. The production auth module is never modified.
  const context=new AsyncLocalStorage<Request>();
  const load=createRequire(resolve("src/lib/reviewed-apply/store.ts"));
  const authModule=load.resolve("../auth.ts");
  load.cache[authModule]={id:authModule,filename:authModule,loaded:true,exports:{auth:async()=>{
    const cookie=context.getStore()?.headers.get("cookie")??"";
    const token=cookie.match(/(?:^|; )authjs\.session-token=([^;]+)/)?.[1];
    if(!token) return null;
    const verified=await decode({token,salt:"authjs.session-token",secret:authSecret});
    return verified?.sub ? {user:{id:verified.sub}} : null;
  }}} as NodeModule;
  // tsx's standalone JSX transform may use the classic React global.
  Object.assign(globalThis,{React});
  const api=load("../../app/api/reviewed-apply/route.ts");
  const ReviewPage=load("../../app/(app)/applications/pilot/page.tsx").default;
  const {AppRouterContext}=load("next/dist/shared/lib/app-router-context.shared-runtime");
  const router={back(){},forward(){},refresh(){},push(){},replace(){},prefetch(){}};
  const server=createServer(async(incoming,res)=>{
    try{
      const data:Buffer[]=[];
      for await(const part of incoming) data.push(Buffer.from(part));
      const request=new Request(base+incoming.url,{method:incoming.method,headers:incoming.headers as HeadersInit,
        ...(incoming.method==="POST"?{body:new Uint8Array(Buffer.concat(data))}:{})});
      const result:Response=await context.run(request,async()=>{
        if (incoming.url?.startsWith("/api/reviewed-apply")) return incoming.method==="POST" ? api.POST(request) : api.GET(request);
        if (incoming.url==="/applications/pilot") {
          const elements=await ReviewPage();
          return new Response(renderToStaticMarkup(React.createElement(AppRouterContext.Provider,{value:router},elements)),
            {headers:{"content-type":"text/html"}});
        }
        return new Response(null,{status:404});
      });
      res.writeHead(result.status,Object.fromEntries(result.headers));
      res.end(Buffer.from(await result.arrayBuffer()));
    } catch (e) { console.error(e);res.writeHead(500).end(); }
  });
  await new Promise<void>((ok,reject)=>{server.once("error",reject);server.listen(3086,"127.0.0.1",ok);});
  const cookie=await userCookie(user.id,user.email);
  const otherCookie=await userCookie(other.id,other.email);
  async function http(path:string,body?:unknown, session=cookie, origin=base) {
    return await new Promise<Response>((resolve,reject)=>{
      const payload=body===undefined?undefined:JSON.stringify(body);
      const req=rawRequest({hostname:"127.0.0.1",port:3086,path,agent:false,method:payload===undefined?"GET":"POST",
        headers:{cookie:session,origin,"content-type":"application/json",...(payload?{"content-length":Buffer.byteLength(payload)}:{})}},response=>{
        const parts:Buffer[]=[];
        response.on("data",chunk=>parts.push(Buffer.from(chunk)));
        response.on("error",reject);
        response.on("end",()=>resolve(new Response(Buffer.concat(parts),{status:response.statusCode,headers:response.headers as HeadersInit})));
      });
      req.on("error",reject);
      req.setTimeout(20_000,()=>req.destroy(new Error("loopback_request_timeout")));
      req.end(payload);
    });
  }
  async function versioned(id:string) { const row=await get(id);return {id,revision:row.revision,digest:row.digest}; }
  try {
    assert.equal((await http("/api/reviewed-apply",{action:"create"},"")).status,401);
    assert.equal((await http("/api/reviewed-apply",{action:"create"},cookie,"https://wrong.invalid")).status,403);
    const draftResponse=await http("/api/reviewed-apply",{action:"create"});
    assert.equal(draftResponse.status,201,await draftResponse.clone().text());
    const {id}=await draftResponse.json() as {id:string};
    const repeated=await http("/api/reviewed-apply",{action:"create"});
    assert.equal((await repeated.json() as {id:string}).id,id,"Same user/job reuses the same draft");
    const v1=await versioned(id);
    assert.deepEqual(await runGreenhouseFixture(id),{posts:0,state:"unavailable"});
    assert.equal((await http("/api/reviewed-apply",{action:"approve",...v1})).status,409,"Never guess required answer");
    assert.equal((await http("/api/reviewed-apply?document="+id,undefined,otherCookie)).status,404);
    assert.equal((await http("/api/reviewed-apply",{action:"approve",...v1},otherCookie)).status,404);
    const page=await http("/applications/pilot");
    assert.equal(page.status,200);
    assert.match(await page.text(),/Apri il PDF esatto|CV esatto/);
    const original=readDraft(await get(id)).snapshot;
    assert.equal(original.tailored.skills[0].name,"SQL");
    assert.equal(original.source.skills[0].name,"Python");
    const pdf=await http("/api/reviewed-apply?document="+id);
    assert.equal(pdf.status,200);
    assert.match(pdf.headers.get("cache-control")??"",/no-store/);
    assert.equal(Buffer.from(await pdf.arrayBuffer()).toString("base64"),original.cvBase64);
    assert.equal((await http("/api/reviewed-apply",{action:"edit",...v1,changes:{answer:"No",coverLetter:secretNumber}})).status,200);
    assert.equal((await http("/api/reviewed-apply",{action:"approve",...v1})).status,409,"A stale tab cannot approve a different version");
    const v2=await versioned(id);
    const approved=await Promise.all([http("/api/reviewed-apply",{action:"approve",...v2}),http("/api/reviewed-apply",{action:"approve",...v2})]);
    assert.deepEqual(approved.map(x=>x.status).sort(),[200,409]);
    const oldFetch=globalThis.fetch;
    globalThis.fetch=async()=>{throw new Error("External Node fetch forbidden in worker test");};
    try {
      const results=await Promise.all([runGreenhouseFixture(id),runGreenhouseFixture(id)]);
      assert.equal(results.reduce((n,r)=>n+r.posts,0),1,JSON.stringify(results));
      assert.ok(results.some(r=>r.state==="submitted"),JSON.stringify(results));
    } finally { globalThis.fetch=oldFetch; }
    const proof=await get(id);
    assert.equal(proof.state,"submitted");
    assert.ok(proof.receiptId?.startsWith("fixture-") && proof.submittedAt && proof.transmitAt);
    assert.equal(proof.digest,v2.digest);
    assert.ok(!proof.encryptedDraft.includes(secretNumber));
    assert.equal(readDraft(proof).snapshot.coverLetter,secretNumber);
    assert.equal(readDraft(proof).snapshot.answer,"No");
    const ordinary=await prisma.application.findUniqueOrThrow({where:{id:proof.applicationId}});
    assert.equal(ordinary.status,PILOT_APP_STATUS);
    assert.equal(ordinary.submittedAt,null,"Never count simulated proof as real delivery");
    const tracked=await http("/applications/pilot");
    assert.match(await tracked.text(),/Ricevuta sintetica registrata/);
    assert.deepEqual(await runGreenhouseFixture(id),{posts:0,state:"unavailable"});
    assert.equal((await http("/api/reviewed-apply",{action:"revoke",...v2})).status,409);

    async function approvedFixture(tag:string) {
      const u=await seedPilot(`pilot-${tag}@example.invalid`);
      const draft=await createPilotDraft(u.id), v=await versioned(draft.id);
      await editPilotDraft(u.id,v.id,v.revision,v.digest,{answer:"No",coverLetter:"Synthetic only"});
      const next=await versioned(draft.id);
      await approvePilotDraft(u.id,next.id,next.revision,next.digest);
      return {u,...next};
    }
    const invalid=await approvedFixture("invalid-cv");
    const {encryptJson}=await import("../src/lib/crypto");
    const corrupt={...readDraft(await get(invalid.id)).snapshot,cvBase64:Buffer.from("not a PDF").toString("base64")};
    await prisma.reviewedApplyPilot.update({where:{id:invalid.id},data:{encryptedDraft:encryptJson(corrupt)}});
    assert.equal((await runGreenhouseFixture(invalid.id)).posts,0);
    assert.equal((await get(invalid.id)).state,"expired","Corrupt bytes refuse before the browser");
    const killed=await approvedFixture("stopped");
    process.env.APPROVED_APPLY_PILOT_STOP="true";
    await assert.rejects(()=>runGreenhouseFixture(killed.id),/pilot_stopped/);
    delete process.env.APPROVED_APPLY_PILOT_STOP;
    assert.equal((await get(killed.id)).transmitAt,null);
    const cancelled=await approvedFixture("revoked");
    const claim=await claimPilotDraft(cancelled.id);
    assert.ok(claim);
    await revokePilotDraft(cancelled.u.id,cancelled.id,cancelled.revision,cancelled.digest);
    assert.equal(await beginTransmit(cancelled.id,claim.claimToken,cancelled.digest,cancelled.revision),false);
    const timed=await approvedFixture("expired");
    const r=await get(timed.id);
    await prisma.reviewedApplyPilot.update({where:{id:timed.id},data:{approvedAt:new Date(Date.now()-120_000),expiresAt:new Date(Date.now()-1_000)}});
    assert.equal((await runGreenhouseFixture(timed.id)).posts,0);
    assert.equal((await get(timed.id)).state,"expired");
    assert.equal(r.receiptId,null);
    for(const mode of ["captcha","login","payment","duplicate","extra_required","ambiguous"] as const) {
      const f=await approvedFixture(mode.replaceAll("_","-"));
      const result=await runGreenhouseFixture(f.id,mode);
      assert.equal(result.posts,mode==="ambiguous"?1:0,JSON.stringify({mode,result}));
      assert.equal((await get(f.id)).receiptId,null);
      assert.equal((await runGreenhouseFixture(f.id)).posts,0);
    }
    await assert.rejects(()=>prisma.reviewedApplyPilot.update({where:{id:cancelled.id},data:{state:"submitted"}}));
    assert.ok((await prisma.reviewedApplyPilotEvent.count({where:{pilotId:id}}))>=5);
    console.log("PASS real review HTTP handlers and rendered page with synthetic Auth.js JWTs -> reviewed snapshot -> Playwright Greenhouse adapter -> stored synthetic receipt; exact PDF bytes, one POST, no real success, failure and ownership checks");
  } finally {server.closeAllConnections(); server.close(); await prisma.$disconnect();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
