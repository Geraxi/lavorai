import {reviewedOfferUrls} from './assisted-reviewed-offers';
import type { PrismaClient } from '@prisma/client';
import {
  canonicalRecruiteeOffer,
  inspectRecruiteeOffer,
  type RecruiteeOfferObservation,
} from './recruitee-form-capability';
import {PUBLICATION_FRESH_MS,OWNED_TEST_PREFIX} from './job-catalogue-policy';
import {discoverRecruiteeCatalogue} from './recruitee-catalogue-discovery';

export { inspectRecruiteeOffer } from './recruitee-form-capability';

type Target = {id:string;externalId:string;url:string;source:string};
type Observation = RecruiteeOfferObservation;

/** Updates existing metadata only. Lock + timestamp fence prevent stale concurrent evidence winning. */
export async function persistRecruiteeObservation(db:PrismaClient,target:Target,observation:Observation) {
 return db.$transaction(async tx=>{
  const canonical=canonicalRecruiteeOffer(target.url);
  if(!canonical){
   await tx.job.updateMany({where:{id:target.id,source:'recruitee',url:target.url,OR:[{catalogueCheckedAt:null},{catalogueCheckedAt:{lte:observation.at}}]},data:{catalogueCheckedAt:observation.at,publicationVerifiedAt:null,applicationFormCapability:'unknown'}});
   return 'invalid_origin';
  }
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`catalogue:${canonical}`}))`;
  const current=await tx.job.findUnique({where:{id:target.id},select:{source:true,url:true,externalId:true,catalogueCheckedAt:true}});
  if(!current||current.source!=='recruitee'||current.externalId!==target.externalId||canonicalRecruiteeOffer(current.url)!==canonical)return 'identity_changed';
  const duplicates=await tx.job.count({where:{source:'recruitee',OR:[{externalId:target.externalId},{url:{in:[canonical,canonical+'/']}}]}});
  if(duplicates!==1 || (observation.providerId!==undefined&&observation.providerId!==target.externalId)){
   await tx.job.updateMany({where:{source:'recruitee',AND:[{OR:[{externalId:target.externalId},{url:{in:[canonical,canonical+'/']}}]},{OR:[{catalogueCheckedAt:null},{catalogueCheckedAt:{lte:observation.at}}]}]},data:{catalogueCheckedAt:observation.at,publicationVerifiedAt:null,applicationFormCapability:'unknown'}});
   return 'collision';
  }
  const capability=observation.capability;
  const data=capability===null ? {catalogueCheckedAt:observation.at} : {
   catalogueCheckedAt:observation.at, applicationFormCapability:capability,
   publicationVerifiedAt:['standard','questions','unsupported'].includes(capability)?observation.at:null,
   ...(capability==='closed'?{closedAt:observation.at}:capability==='unknown'?{}:{closedAt:null,cachedAt:observation.at}),
  };
  const result=await tx.job.updateMany({where:{id:target.id,source:'recruitee',url:current.url,OR:[{catalogueCheckedAt:null},{catalogueCheckedAt:{lte:observation.at}}]},data});
  return result.count?capability??'transient':'stale_observation';
 },{timeout:5000});
}
/**
 * Code default allowlist for catalogue refresh + discovery. Includes the
 * historical standard-form tenants (docs/recruitee-catalogue-release.md) and
 * Italian Recruitee boards from RECRUITEE_COMPANIES so Affidea and peers are
 * classified even when RECRUITEE_CATALOGUE_REFRESH_TENANTS is a short env list.
 * Env values are merged in; invalid tokens still fail closed.
 */
export const DEFAULT_RECRUITEE_CATALOGUE_REFRESH_TENANTS = [
  // Historical standard-form tenants (2026-10-28 audit)
  "foodlabs1", "ccmeurope", "jobsdeerns", "wacomeurope", "boggimilano1",
  "optics11", "jobsmistertemp", "machinelearningreply", "natuvion", "pysae",
  "focusentertainment",
  // Italian Recruitee seeds (RECRUITEE_COMPANIES country=IT)
  "affideaitaly", "kodland", "italconsult", "exelab", "miaplatform",
  "mobilae1", "oneworks", "switchojob",
] as const;

/** Italian tenants preferred when draining the unclassified-open backlog. */
export const ITALIAN_RECRUITEE_CATALOGUE_TENANTS = [
  "boggimilano1", "jobsdeerns", "affideaitaly", "kodland", "italconsult",
  "exelab", "miaplatform", "mobilae1", "oneworks", "switchojob",
] as const;

export function refreshTenants(raw:string|undefined):string[] {
 const fromEnv=(raw??'').split(',').map(x=>x.trim()).filter(Boolean);
 if(fromEnv.some(x=>!/^[a-z0-9-]+$/.test(x)))throw Error('Explicit approved tenant list required (1–64)');
 const merged=[...new Set([...DEFAULT_RECRUITEE_CATALOGUE_REFRESH_TENANTS, ...fromEnv])];
 if(!merged.length||merged.length>64)throw Error('Explicit approved tenant list required (1–64)');
 return merged;
}

function tenantSourceWhere(tenants:string[]) {
 return {
  source:'recruitee' as const,
  NOT:{url:{startsWith:OWNED_TEST_PREFIX}},
  OR:[
   ...tenants.map(t=>({url:{startsWith:`https://${t}.recruitee.com/o/`}})),
   {url:{in:reviewedOfferUrls(process.env.ASSISTED_RECRUITEE_REVIEW_URLS)}},
  ],
 };
}

const targetSelect={id:true,externalId:true,url:true,source:true} as const;

/**
 * Prefer open unclassified (Italian first), then open with stale publication
 * evidence, then closed rows due for reopen detection. Closed 404s must not
 * monopolize every 200-row batch ahead of live Italian offers.
 */
export async function selectRecruiteeRefreshTargets(
 db:PrismaClient,
 tenants:string[],
 limit:number,
 now=new Date(),
):Promise<Target[]> {
 const sourceWhere=tenantSourceWhere(tenants);
 const italianOr=ITALIAN_RECRUITEE_CATALOGUE_TENANTS.map(t=>({url:{startsWith:`https://${t}.recruitee.com/o/`}}));
 const unclassified={OR:[{applicationFormCapability:null},{applicationFormCapability:'unknown'}]};
 const seen=new Set<string>();
 const out:Target[]=[];
 const push=(rows:Target[])=>{
  for(const row of rows){
   if(seen.has(row.id)||out.length>=limit)continue;
   seen.add(row.id);
   out.push(row);
  }
 };
 const remaining=()=>Math.max(0,limit-out.length);
 // Null checks first so a transient failure is not retried ahead of never-checked rows.
 const neverChecked={catalogueCheckedAt:null};
 const checkedOrder=[{catalogueCheckedAt:{sort:'asc' as const,nulls:'first' as const}},{id:'asc' as const}];
 const dueBefore=new Date(+now-6*60*60_000);

 async function fill(where:object,orderBy:object[]){
  if(!remaining())return;
  push(await db.job.findMany({where,orderBy,take:remaining(),select:targetSelect}));
 }

 // 1. Open unclassified: Italian never-checked, then other never-checked,
 //    then previously checked (oldest attempt) so 404/429 rotation still advances.
 if(italianOr.length){
  await fill({AND:[sourceWhere,{closedAt:null},unclassified,neverChecked,{OR:italianOr}]},[{id:'asc'}]);
 }
 await fill({AND:[sourceWhere,{closedAt:null},unclassified,neverChecked,{NOT:{OR:italianOr}}]},[{id:'asc'}]);
 if(italianOr.length){
  await fill({AND:[sourceWhere,{closedAt:null},unclassified,{OR:italianOr}]},checkedOrder);
 }
 await fill({AND:[sourceWhere,{closedAt:null},unclassified,{NOT:{OR:italianOr}}]},checkedOrder);

 // 2. Open rows with aging publication evidence, never-checked or due (>6h).
 const staleBefore=new Date(+now-PUBLICATION_FRESH_MS/2);
 const aging={closedAt:null,applicationFormCapability:{in:['standard','questions','unsupported']},OR:[{publicationVerifiedAt:null},{publicationVerifiedAt:{lt:staleBefore}}]};
 await fill({AND:[sourceWhere,aging,neverChecked]},[{publicationVerifiedAt:{sort:'asc',nulls:'first'}},{id:'asc'}]);
 await fill({AND:[sourceWhere,aging,{catalogueCheckedAt:{lt:dueBefore}}]},[{publicationVerifiedAt:{sort:'asc',nulls:'first'}},{id:'asc'}]);

 // 3. Closed / leftover reopen checks: never-checked, then stale (>24h).
 const reopenBefore=new Date(+now-PUBLICATION_FRESH_MS);
 await fill({AND:[sourceWhere,neverChecked]},[{id:'asc'}]);
 await fill({AND:[sourceWhere,{catalogueCheckedAt:{lt:reopenBefore}}]},checkedOrder);
 return out;
}

export async function refreshRecruiteeCatalogue(db:PrismaClient, options:{tenants:string[];limit?:number;budgetMs?:number;fetcher?:typeof fetch;discover?:boolean}) {
 const tenants=refreshTenants(options.tenants.join(','));
 const limit=options.limit??200,budget=options.budgetMs??210_000;
 if(!Number.isInteger(limit)||limit<1||limit>200||budget<1000||budget>210_000)throw Error('Invalid refresh bounds');
 const started=Date.now();const deadline=started+budget;
 // Reserve bounded discovery time when enabled so slow existing rows cannot
 // permanently starve new offers. Both phases share the same overall deadline.
 const refreshDeadline=options.discover&&budget>=50_000?deadline-35_000:deadline;
 const sourceWhere=tenantSourceWhere(tenants);
 const targets=await selectRecruiteeRefreshTargets(db,tenants,limit);
 let cursor=0;const counts:Record<string,number>={};
 async function worker(){while(cursor<targets.length&&Date.now()+13_000<refreshDeadline){const target=targets[cursor++];const observation=await inspectRecruiteeOffer(target.url,options.fetcher);const outcome=await persistRecruiteeObservation(db,target,observation);counts[outcome]=(counts[outcome]??0)+1;await new Promise(r=>setTimeout(r,600));}}
 await Promise.all([worker(),worker()]);
 const unclassifiedOpen=await db.job.count({where:{AND:[sourceWhere,{closedAt:null},{OR:[{applicationFormCapability:null},{applicationFormCapability:'unknown'}]}]}});
 const pending=await db.job.count({where:{AND:[sourceWhere,{OR:[{catalogueCheckedAt:null},{catalogueCheckedAt:{lt:new Date(Date.now()-6*60*60_000)}}]}]}});
 const staleStandard=await db.job.count({where:{AND:[sourceWhere,{applicationFormCapability:'standard',OR:[{publicationVerifiedAt:null},{publicationVerifiedAt:{lt:new Date(Date.now()-PUBLICATION_FRESH_MS)}}]}]}});
 const discovery=options.discover?await discoverRecruiteeCatalogue(db,{tenants,deadline,fetcher:options.fetcher}):null;
 return {selected:targets.length,processed:cursor,counts,unclassifiedOpen,pending,staleStandard,discovery,deadlineReached:cursor<targets.length,elapsedMs:Date.now()-started,requiresFollowup:unclassifiedOpen>0||pending>0||staleStandard>0||cursor<targets.length||!!counts.transient||!!counts.collision||!!discovery?.created};
}

/** Run a bounded refresh when the env flag is on. Used from sync-jobs / auto-apply. */
export async function maybeRefreshRecruiteeCatalogue(
 db:PrismaClient,
 options:{budgetMs?:number;limit?:number;fetcher?:typeof fetch}={},
):Promise<Record<string,unknown>|null> {
 if(process.env.RECRUITEE_CATALOGUE_REFRESH_ENABLED!=='true')return null;
 const budgetMs=Math.min(Math.max(options.budgetMs??45_000,1_000),210_000);
 if(budgetMs<20_000)return {skipped:true,reason:'budget_too_small'};
 try{
  const tenants=refreshTenants(process.env.RECRUITEE_CATALOGUE_REFRESH_TENANTS);
  return await refreshRecruiteeCatalogue(db,{
   tenants,
   limit:options.limit??80,
   budgetMs,
   fetcher:options.fetcher,
   discover:process.env.RECRUITEE_CATALOGUE_DISCOVERY_ENABLED==='true',
  });
 }catch(err){
  console.error('[recruitee-catalogue] bounded refresh failed',err);
  return {error:'catalogue_refresh_failed'};
 }
}
