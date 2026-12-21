import { Icon } from "@/components/design/icon";
import type { EvidenceStep } from "@/lib/application-timeline";

type StepState = EvidenceStep["state"];
// Scannable status: a leading icon + colored chip per step, so the state reads
// at a glance instead of as a run of "Recorded / Not confirmed" text.
const STATE_META: Record<string, { icon: "check" | "alert-circle" | "circle"; tone: string; label: [string, string] }> = {
  observed: { icon: "check", tone: "mint", label: ["Registrato", "Recorded"] },
  problem: { icon: "alert-circle", tone: "rose", label: ["Problema segnalato", "Problem reported"] },
  pending: { icon: "circle", tone: "neutral", label: ["Non confermato", "Not confirmed"] },
};

export function EvidenceTimeline({ steps, locale }: { steps: EvidenceStep[]; locale: string }) {
  const en = locale === "en";
  const labels = { prepared: ["Materiali preparati", "Prepared materials"], submitted: ["Invio registrato", "Submission recorded"], delivered: ["Ricezione confermata", "Receipt confirmed"], response: ["Risposta recruiter rilevata", "Recruiter reply detected"] };
  const sources: Record<string, string[]> = { delivery_failure: ["Problema di invio o consegna registrato; verifica i dettagli", "Submission or delivery problem recorded; review the details"], materials: ["Documenti disponibili · data di preparazione sconosciuta", "Materials available · preparation time unknown"], ats_receipt: ["Ricevuta verificata del portale", "Verified portal receipt"], provider_acceptance: ["Accettazione provider · consegna separata", "Provider acceptance · delivery is separate"], no_receipt: ["Nessuna prova verificabile di invio", "No verifiable submission evidence"], recipient_server: ["Consegna al server, non lettura umana", "Server delivery, not human reading"], classified_message: ["Messaggio classificato come recruiter; categoria stimata", "Message classified as recruiter; category is an estimate"] };
  const metaFor = (state: StepState) => STATE_META[state] ?? STATE_META.pending;
  return (
    <section className="evidence-tl" aria-label={en ? "Application evidence" : "Prove della candidatura"}>
      <h3 className="evidence-tl-title">{en ? "What we can verify" : "Cosa possiamo verificare"}</h3>
      <ol className="evidence-tl-list">
        {steps.map((step) => {
          const m = metaFor(step.state);
          const note = step.state === "observed" || step.state === "problem"
            ? sources[step.source]?.[en ? 1 : 0]
            : (en ? "No matching evidence available." : "Nessuna prova corrispondente disponibile.");
          return (
            <li key={step.kind} className={`evidence-tl-step is-${step.state}`}>
              <span className={`evidence-tl-ico ui-acc-${m.tone}`} aria-hidden>
                <Icon name={m.icon} size={13} />
              </span>
              <div className="evidence-tl-body">
                <div className="evidence-tl-head">
                  <strong className="evidence-tl-label">{labels[step.kind][en ? 1 : 0]}</strong>
                  <span className={`evidence-tl-chip ui-acc-${m.tone}`}>{m.label[en ? 1 : 0]}</span>
                </div>
                {note ? <p className="evidence-tl-note">{note}</p> : null}
                <small className="evidence-tl-time">
                  {step.at
                    ? <time dateTime={step.at}>{new Date(step.at).toLocaleString(en ? "en-GB" : "it-IT")}</time>
                    : (en ? "Timestamp unknown" : "Data sconosciuta")}
                </small>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
