import { prisma } from "../src/lib/db";
import { pilotStopped } from "../src/lib/reviewed-apply/scope";
import { runGreenhouseFixture } from "../src/lib/reviewed-apply/greenhouse-fixture";

async function main() {
  if (pilotStopped()) throw new Error("Local synthetic pilot is disabled");
  // One bounded drain; never registered as a production cron.
  const row=await prisma.reviewedApplyPilot.findFirst({
    where:{state:"approved",application:{status:"reviewed_apply_fixture"}},orderBy:{approvedAt:"asc"},select:{id:true},
  });
  const result=row ? await runGreenhouseFixture(row.id) : {posts:0,state:"empty"};
  console.log(JSON.stringify({fixture:true,...result}));
}
main().catch(()=>{console.error("Local pilot worker failed");process.exitCode=1;}).finally(()=>prisma.$disconnect());
