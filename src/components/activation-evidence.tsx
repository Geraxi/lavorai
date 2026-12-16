import type { loadActivationEvidence } from "@/lib/activation-evidence";
type Metrics = Awaited<ReturnType<typeof loadActivationEvidence>>;
export function ActivationEvidence({ metrics: m, compact = false }: { metrics: Metrics | null; compact?: boolean }) {
  if (!m) return <section className="adm-card" role="status">Metriche di attivazione non disponibili. Ricarica per riprovare; i dati non sono zero.</section>;
  const labels = ["Email verificata", "CV caricato", "Preferenze impostate", "Prima candidatura confermata", "Risposta recruiter rilevata"];
  if (compact) return <section className="adm-card product-activation-card" aria-labelledby="product-activation">
    <div className="product-section-heading">
      <span className="product-eyebrow">Nel periodo</span>
      <h2 className="adm-card-title" id="product-activation">Attivazione con prove</h2>
      <p className="adm-card-sub">{m.cohort} iscritti · esclusi i test · stato attuale</p>
    </div>
    <div className="product-activation-grid">
      <table className="product-evidence"><thead><tr><th scope="col">Passaggio</th><th scope="col">Con prove</th><th scope="col">Senza prova</th></tr></thead>
        <tbody>{m.stages.map(s => <tr key={s.index}><th scope="row">{labels[s.index]}</th><td>{s.completed} / {s.entering}</td><td>{s.withoutEvidence}</td></tr>)}</tbody>
      </table>
      <dl className="product-signals" aria-label="Segnali osservati">
        {([
          ["Carte verificate nella coorte", m.observations.card],
          ["Avvii Google nel periodo", m.observations.googleStarts],
          ["Errori Google nel periodo", m.observations.googleFailures],
        ] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? "Sconosciuto"}</dd></div>)}
      </dl>
    </div>
    <p className="product-note"><strong>Intera coorte:</strong> {m.firstConfirmed} con invio confermato · {m.recruiterResponse} con risposta recruiter · {m.unverifiedLegacy} candidature storiche non verificabili.</p>
    <details className="product-method"><summary>Come leggere le prove</summary>
      <p>Ogni passaggio considera chi ha completato i precedenti. Senza prova non significa abbandono. Invii confermati: escluse email accettate senza consegna, aperture e stati manuali.</p>
      <p>Carta: solo nuove verifiche Stripe, non carte salvate o pagamenti. Google: segnali del browser, anche test o anonimi, incompleti o ripetuti. Nessun tasso o storico stimato.</p>
    </details>
  </section>;
  return <section className="adm-card"><div className="adm-card-head"><div><h2 className="adm-card-title">Attivazione con prove</h2><p className="adm-card-sub">{m.cohort} iscritti nel periodo, account test esclusi. Stato attuale della coorte, non una cronologia degli abbandoni.</p></div></div>
    <div className="activation-evidence-table"><table><thead><tr><th>Passaggio</th><th>Con prove</th><th>Ancora senza prova</th></tr></thead><tbody>{m.stages.map(s => <tr key={s.index}><td>{labels[s.index]}</td><td>{s.completed} / {s.entering}</td><td>{s.withoutEvidence}</td></tr>)}</tbody></table></div>
    <p className="adm-card-sub">Ogni riga considera chi soddisfa i passaggi precedenti. Senza prova non significa abbandono. Su tutta la coorte: {m.firstConfirmed} utenti con almeno un invio confermato; {m.recruiterResponse} con risposta classificata come recruiter. Email accettate senza consegna, aperture e stati manuali esclusi dagli invii confermati. {m.unverifiedLegacy} candidature storiche hanno esito non verificabile.</p>
    <div className="activation-observations">{[["Carta verificata · utenti della coorte", m.observations.card], ["Avvii Google osservati · periodo", m.observations.googleStarts], ["Errori Google osservati · periodo", m.observations.googleFailures]].map(([label, value]) => <div key={label!}><span>{label}</span><strong>{value ?? "Sconosciuto"}</strong></div>)}</div>
    <p className="adm-card-sub">Carta: solo nuove verifiche server Stripe, non carte attualmente presenti né pagamenti. Google: segnali browser first-party, inclusi eventuali tentativi test/anonimi; possono mancare o ripetersi. Nessun tasso di errore o storico ricostruito. Nessuna osservazione disponibile = sconosciuto.</p>
  </section>;
}
