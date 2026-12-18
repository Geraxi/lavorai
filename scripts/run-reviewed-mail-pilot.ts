import { randomUUID } from "node:crypto";
import { prisma } from "../src/lib/db";
import { drainFixtureMail, repairFixtureReceiptOutbox, saveFixtureUsage } from "../src/lib/reviewed-apply/mail/outbox";
import { classifyResendResponse, mailPilotStopped } from "../src/lib/reviewed-apply/mail/policy";
import { syntheticEmail } from "../src/lib/reviewed-apply/scope";

async function main() {
  if(mailPilotStopped()) throw new Error("local_mail_pilot_disabled");
  const now=new Date();
  const day=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1));
  const month=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1));
  // Rebuild fake provider counters from its accepted fixture ledger.
  const dayStart=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));
  const monthStart=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1));
  const [dayUsed,monthUsed]=await Promise.all([dayStart,monthStart].map(from=>prisma.reviewedMailAttempt.count({
    where:{outcome:"accepted",settledAt:{gte:from,lte:now}},
  })));
  await saveFixtureUsage({object:"usage",emails:{
    daily:{used:dayUsed,sent:dayUsed,received:0,limit:100,resets_at:day.toISOString()},
    monthly:{used:monthUsed,sent:monthUsed,received:0,limit:3000,resets_at:month.toISOString()},
  },rate_limit:{limit:10}},now);
  const repaired=await repairFixtureReceiptOutbox();
  const result=await drainFixtureMail(async envelope=>{
    if(!syntheticEmail(envelope.to)||envelope.signal.aborted) return {kind:"rejected"};
    return classifyResendResponse(200,{id:"fixture-email-"+randomUUID()},null);
  });
  console.log(JSON.stringify({fixture:true,repaired,...result}));
}
main().catch(()=>{console.error("Local mail pilot stopped or failed");process.exitCode=1;}).finally(()=>prisma.$disconnect());
