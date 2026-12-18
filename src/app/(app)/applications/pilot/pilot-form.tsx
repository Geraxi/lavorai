"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

const errors:Record<string,string>={
  required_answer:"Rispondi alla domanda obbligatoria e salva prima di approvare.",
  revision_changed:"La revisione è cambiata. Ricarica la pagina prima di approvare.",
  revocation_too_late:"L’invio di prova è già iniziato. Controlla l’esito prima di riprovare.",
  daily_cap:"Hai raggiunto il limite giornaliero del pilot.",
  job_changed:"L’annuncio è cambiato o scaduto. Questa bozza non può essere inviata.",
  profile_required:"Completa prima il profilo sintetico.",
};

type Review={id:string;revision:number;digest:string;state:string;coverLetter:string;answer:"Yes"|"No"|null;question:string};
export function PilotForm({review,canCreate=false}:{review?:Review; canCreate?:boolean}) {
  const router=useRouter();
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const [letter,setLetter]=useState(review?.coverLetter??"");
  const [answer,setAnswer]=useState<"Yes"|"No"|"">(review?.answer??"");
  const dirty=!!review && (letter!==review.coverLetter || answer!==(review.answer??""));
  function updateAnswer(value:string) { if (value===""||value==="Yes"||value==="No") setAnswer(value); }
  async function send(action:"create"|"edit"|"approve"|"revoke") {
    if (busy) return;
    setBusy(true);setError("");
    try {
      const body=review ? {action,id:review.id,revision:review.revision,digest:review.digest,
        ...(action==="edit"?{changes:{coverLetter:letter,answer:answer||null}}:{})} : {action};
      const response=await fetch("/api/reviewed-apply",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const result=await response.json();
      if (!response.ok) { setError(errors[result.error]??"Azione non completata. Nessun nuovo invio autorizzato."); return; }
      router.refresh();
    } catch { setError("Errore di connessione. Ricarica per verificare lo stato."); }
    finally { setBusy(false); }
  }
  if (!review) return canCreate ? <div>
    <button className="btn btn-primary" type="button" disabled={busy} onClick={()=>void send("create")}>Prepara una bozza</button>
    {error&&<p role="alert">{error}</p>}
  </div> : null;
  const editable=review.state==="draft"||review.state==="approved";
  const revocable=editable||review.state==="claimed"||review.state==="needs_user_input";
  return <section className="space-y-3">
    <label className="block" htmlFor="pilot-letter">Lettera di presentazione</label>
    <textarea id="pilot-letter" className="w-full rounded-md border p-3" rows={8} maxLength={3000} value={letter} onChange={event=>setLetter(event.target.value)} disabled={!editable||busy}/>
    <label className="block" htmlFor="pilot-question">{review.question} (obbligatoria)</label>
    <select id="pilot-question" className="rounded-md border p-2" value={answer} onChange={event=>updateAnswer(event.target.value)} disabled={!editable||busy}>
      <option value="">Nessuna risposta</option><option value="Yes">Sì</option><option value="No">No</option>
    </select>
    {dirty&&<p>Salvando le modifiche crei una nuova revisione e annulli l’eventuale approvazione.</p>}
    <div className="flex flex-wrap gap-3">
      {editable&&<button type="button" className="btn" disabled={!dirty||busy} onClick={()=>void send("edit")}>Salva modifica</button>}
      {review.state==="draft"&&<button type="button" className="btn btn-primary" disabled={dirty||!review.answer||busy} onClick={()=>void send("approve")}>Approva questa revisione per il test</button>}
      {revocable&&<button type="button" className="btn" disabled={busy} onClick={()=>void send("revoke")}>Annulla candidatura di prova</button>}
    </div>
    {error&&<p role="alert">{error}</p>}
  </section>;
}
