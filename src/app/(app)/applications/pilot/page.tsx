import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { MAIL_ACCOUNT, mailPilotEnabled } from "@/lib/reviewed-apply/mail/policy";
import { getOwnedDraft, pilotMatch, readDraft } from "@/lib/reviewed-apply/store";
import { pilotStopped } from "@/lib/reviewed-apply/scope";
import { PilotForm } from "./pilot-form";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const labels:Record<string,string>={
  draft:"Da approvare",approved:"Approvata per il test",claimed:"Presa in carico",transmitting:"Test in corso",
  submitted:"Ricevuta sintetica registrata",needs_user_input:"Risposta obbligatoria mancante",blocked:"Bloccata",
  expired:"Scaduta",duplicate:"Duplicata",failed:"Esito non confermato",
};

export default async function ReviewPilotPage() {
  if (pilotStopped()) notFound();
  const session=await auth(),userId=session?.user?.id;
  if (!userId) notFound();
  const match=await pilotMatch(userId).catch(()=>null);
  if (!match) return <main className="space-y-3 p-6"><h1>Pilot candidature</h1><p>Nessun annuncio sintetico disponibile.</p></main>;
  const row=match.row ? await getOwnedDraft(userId,match.row.id) : null;
  const snapshot=row ? readDraft(row).snapshot : null;
  const notice=row?.state==="submitted"&&mailPilotEnabled()?await prisma.reviewedMailOutbox.findFirst({
    where:{userId,account:MAIL_ACCOUNT,template:"pilot_receipt",eventRef:row.id},select:{state:true},
  }).catch(()=>null):null;
  const utcDay=(d:Date|null|undefined)=>d?.toISOString().slice(0,10);
  const used=utcDay(row?.transmitAt)===utcDay(new Date()) ? 1 : 0;
  return <main className="mx-auto max-w-4xl space-y-6 p-6">
    <header className="space-y-1">
      <h1 className="text-2xl font-semibold">Revisione candidature</h1>
      <p>Ambiente di prova. Nessun dato viene inviato a datori di lavoro.</p>
      <p>Tentativi di prova oggi (UTC): {used}/1.</p>
    </header>
    <section className="space-y-2 rounded-lg border p-4">
      <h2 className="text-xl">{match.title} · {match.company}</h2><p>{match.description}</p>
      {!row&&<><PilotForm canCreate={match.hasProfile}/>{!match.hasProfile&&<p>Prima carica il profilo sintetico.</p>}</>}
    </section>
    {row&&snapshot&&<section className="space-y-4 rounded-lg border p-4">
      <div>
        <h2 className="text-xl">Revisione {row.revision} · {labels[row.state]??row.state}</h2>
        <p>Riscontro CV: {snapshot.score===null?"non valutabile":`${snapshot.score}/100`}</p>
        <ul>{snapshot.reasons.map(reason=><li key={reason}>{reason}</li>)}</ul>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {[["Profilo originale",snapshot.source],["CV su misura",snapshot.tailored]].map(([label,profile])=>
          typeof profile === "object"&&<div key={String(label)} className="rounded-md border p-3">
            <h3 className="font-semibold">{String(label)}</h3>
            <p>{profile.title}</p>
            <p>Esperienze: {profile.experiences.map(x=>x.role).join(" · ")||"Non indicate"}</p>
            <p>Competenze: {profile.skills.map(x=>x.name).join(" · ")||"Non indicate"}</p>
          </div>)}
      </div>
      <a className="underline" href={`/api/reviewed-apply?document=${encodeURIComponent(row.id)}`} target="_blank" rel="noreferrer">Apri il PDF esatto di questa revisione</a>
      <p>Destinazione simulata: {snapshot.job.url}</p>
      <PilotForm key={row.revision} review={{id:row.id,revision:row.revision,digest:row.digest,state:row.state,
        coverLetter:snapshot.coverLetter,answer:snapshot.answer,question:snapshot.question}}/>
      {row.state==="approved"&&row.expiresAt&&<p>Approvata per 15 minuti. In attesa del worker di test.</p>}
      {row.state==="submitted"&&row.receiptId&&row.submittedAt&&<div role="status">
        <p>Ricevuta sintetica: {row.receiptId}</p><p>Registrata: {row.submittedAt.toISOString()}</p>
        {mailPilotEnabled()&&<p>Notifica di test: {notice?.state==="accepted"?"accettata dal provider finto":notice?.state==="uncertain"?"esito incerto, nessun reinvio automatico":notice?.state==="failed"||notice?.state==="expired"?"non inviata":"in attesa"}.</p>}
        <p>CV versione {row.revision}, SHA-256: <code className="break-all">{snapshot.cvDigest}</code></p>
      </div>}
      {row.state==="needs_user_input"&&<p role="status">Il modulo richiede una risposta aggiuntiva. Nessun dato trasmesso: verifica il modulo prima di una nuova approvazione.</p>}
      {row.failure&&<p role="status">Nessun nuovo tentativo automatico. Codice: {row.failure}.</p>}
    </section>}
  </main>;
}
