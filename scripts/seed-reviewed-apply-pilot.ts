import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/db";
import { PILOT_JOB_ID,PILOT_JOB_URL,PILOT_SOURCE,pilotStopped,syntheticEmail } from "../src/lib/reviewed-apply/scope";

export async function seedPilot(email:string,localPassword?:string) {
  if (pilotStopped() || !syntheticEmail(email)) throw new Error("Cannot seed outside the local synthetic pilot");
  if (localPassword && (localPassword.length<12 || Buffer.byteLength(localPassword,"utf8")>72)) {
    throw new Error("Local demo password must be 12–72 bytes");
  }
  const passwordHash=localPassword ? await bcrypt.hash(localPassword,12) : undefined;
  const now=new Date();
  const user=await prisma.user.upsert({where:{email},update:passwordHash?{passwordHash}:{},create:{
    ...(passwordHash?{passwordHash}:{}),
    email,emailVerified:now,name:"Alex Esempio",onboardedAt:now,privacyConsentAt:now,tier:"pro",subscriptionStatus:"active",
    currentPeriodEnd:new Date(+now+86400000),
    cvProfile:{create:{
      firstName:"Alex",lastName:"Esempio",email,city:"Milano",title:"Data Analyst",summary:"Profilo sintetico per il test locale.",
      skillsJson:JSON.stringify([{name:"Python"},{name:"SQL"},{name:"Excel"}]),
      experiencesJson:JSON.stringify([{role:"Assistente",company:"Azienda finta",startDate:"2022"},{role:"Data Analyst",company:"Azienda sintetica",startDate:"2024"}]),
    }},
    preferences:{create:{autoApplyMode:"off",autoApplyOn:false}},
  }});
  await prisma.job.upsert({where:{externalId_source:{externalId:PILOT_JOB_ID,source:PILOT_SOURCE}},update:{},create:{
    externalId:PILOT_JOB_ID,source:PILOT_SOURCE,title:"Data Analyst",company:"Datore di prova (finto)",location:"Milano",
    description:"Annuncio sintetico. Cerchiamo Data Analyst con SQL ed Excel a Milano.",url:PILOT_JOB_URL,
  }});
  return user;
}
if (process.argv[1]?.endsWith("seed-reviewed-apply-pilot.ts")) {
  seedPilot(process.argv[2]??"",process.env.APPROVED_PILOT_DEMO_PASSWORD).then(()=>console.log("Synthetic fixture created"))
    .catch(()=>{console.error("Synthetic fixture refused");process.exitCode=1;}).finally(()=>prisma.$disconnect());
}
