import { hasVerifiedSubmissionReceipt } from "@/lib/submission-receipt";
import { ROLLOUT_BUDGET_HELD_MESSAGE } from "@/lib/application-rollout";
import { PREPARED_MATERIALS_REVIEW_MESSAGE } from "@/lib/prepared-application-reuse";

export interface DeliveryView {
  phase: "confirmed" | "accepted" | "delivered" | "failed" | "unconfirmed" | "pending" | "manual";
  label: string;
  detail: string;
  tone: "positive" | "warning" | "neutral";
  action?: "privacy_consent";
}
export function applicationDeliveryView(app: {
  status: string;
  submittedVia: string | null;
  submitConfirmation: string | null;
  submissionReceiptJson?: string | null;
  errorMessage?: string | null;
  confirmedAt?: Date | string | null;
  submittedAt?: Date | string | null;
  emailAttempts?: Array<{ status: string; acceptedAt?: Date | string | null; providerEmailId?: string | null }>;
}): DeliveryView {
  const email = app.emailAttempts?.[0];
  if (app.status === "assisted_draft") return { phase: "manual", label: "Preparazione assistita, non inviata", tone: "neutral",
    detail: "Controlla documenti e risposte in Offerte → Opportunità con completamento manuale. Nessun invio effettuato." };
  if (app.status === "assisted_cancelled") return { phase: "manual", label: "Preparazione interrotta", tone: "neutral",
    detail: "La preparazione è stata interrotta prima del passaggio al datore di lavoro. Nessun invio effettuato." };
  if (app.status === "assisted_unconfirmed" && app.submitConfirmation === "SUBMISSION_STARTED") return { phase: "unconfirmed", label: "Invio in verifica", tone: "warning", detail: "L'esito non è ancora verificato. Non ripetere automaticamente la candidatura." };
  if (app.status === "assisted_unconfirmed" && ["NOT_SUBMITTED", "REJECTED_NOT_SENT"].includes(app.submitConfirmation ?? "")) return { phase: "failed", label: "Non inviata o rifiutata", tone: "warning", detail: "Nessuna accettazione verificata. Non ripetiamo automaticamente la candidatura." };
  if (app.status === "assisted_unconfirmed" && app.errorMessage?.startsWith("Esito invio")) return { phase: "unconfirmed", label: "Invio non verificato", tone: "warning", detail: "Non è disponibile una ricevuta. Verifica prima di ripetere." };
  if (app.status === "assisted_unconfirmed") return { phase: "unconfirmed", label: "Completamento esterno, non verificato", tone: "warning",
    detail: "L'apertura del modulo e la dichiarazione del candidato non provano l'accettazione. Non ripetiamo l'invio automaticamente." };
  if (app.status === "diagnostic") {
    if (email?.status === "delivered" && email.providerEmailId) {
      return { phase: "delivered", label: "Email consegnata", tone: "neutral",
        detail: "Test: il server destinatario ha accettato il messaggio. Non è una conferma del datore di lavoro." };
    }
    if (email && ["accepted", "delayed"].includes(email.status) && email.providerEmailId) {
      return { phase: "accepted", label: "Email accettata", tone: "neutral",
        detail: "Test: Resend ha accettato l'invio (id registrato). Non è una conferma del datore di lavoro." };
    }
    if (email && ["failed", "bounced", "complained"].includes(email.status)) {
      return { phase: "failed", label: email.status === "complained" ? "Email segnalata" : "Email non consegnata", tone: "warning",
        detail: "Test: il provider ha segnalato un problema. Non è un esito del datore di lavoro." };
    }
    return { phase: "pending", label: "Test diagnostico", tone: "neutral",
      detail: `Dati fittizi, esclusi da quote e risultati. Stato provider: ${email?.status ?? "non inviato"}.` };
  }
  if (app.confirmedAt) return { phase: "confirmed", label: "Ricevuta ATS confermata", tone: "positive",
    detail: "L'azienda ha inviato una conferma di ricezione. Non è ancora una risposta umana." };
  if (app.submittedVia === "mock_demo" || app.submitConfirmation === "DRY_RUN") return { phase: "pending", label: "Anteprima, non inviata", tone: "neutral", detail: "Materiali dimostrativi, senza invio a un'azienda." };
  if (app.submitConfirmation === "MAILBOX_NO_BOUNCE") return { phase: "delivered", label: "Inviata, nessun rimbalzo", tone: "neutral",
    detail: "Inviata dalla casella; nessun rimbalzo nel thread. Non è un'accettazione confermata dall'azienda." };
  if (app.submitConfirmation === "UNCONFIRMED") return { phase: "unconfirmed", label: "Esito da verificare", tone: "warning", detail: "Manca una prova verificabile. Controlla il portale prima di un altro tentativo." };
  if (email && ["failed", "bounced", "complained"].includes(email.status)) {
    return { phase: "failed", label: email.status === "complained" ? "Email segnalata" : "Email non consegnata", tone: "warning",
      detail: "Il provider ha segnalato un problema. Non effettuiamo un altro invio automatico." };
  }
  if (email?.status === "delivered" && email.providerEmailId) return { phase: "delivered", label: "Email consegnata", tone: "positive",
    detail: "Il server email destinatario ha accettato il messaggio. Questo non prova una lettura o una risposta del recruiter." };
  if (email && ["accepted", "delayed"].includes(email.status) && email.providerEmailId) {
    return { phase: "accepted", label: email.status === "delayed" ? "Consegna email in ritardo" : "Email accettata dal provider", tone: "neutral",
      detail: "L'invio è registrato dal provider; la consegna al destinatario non è ancora confermata." };
  }
  if (app.status === "success" && hasVerifiedSubmissionReceipt(app.submissionReceiptJson, app.submittedVia)) {
    return { phase: "confirmed", label: "Ricevuta ATS verificata", tone: "positive",
      detail: "Il portale ha confermato la ricezione della candidatura. L'azienda decide se e quando rispondere." };
  }
  if (app.submittedVia === "manual" || app.submitConfirmation === "MANUAL") {
    return { phase: "manual", label: "Invio dichiarato da te", tone: "neutral", detail: "Candidatura importata manualmente, senza verifica di invio da LavorAI." };
  }
  if (app.status === "success" && app.submittedAt) {
    return { phase: "unconfirmed", label: "Invii registrati, senza conferma", tone: "warning",
      detail: "Candidatura registrata come inviata, senza ricevuta verificabile. Non è una nuova prova e non rilanciamo l'invio." };
  }
  if (app.submitConfirmation === "UNCONFIRMED" || app.submitConfirmation === "SUBMISSION_STARTED" || email?.status === "unknown" || app.status === "success") {
    return { phase: "unconfirmed", label: "Esito da verificare", tone: "warning",
      detail: "Manca una prova verificabile. Non effettuiamo un nuovo invio per evitare duplicati; controlla il portale o le email ricevute." };
  }
  if (app.status === "failed" && app.errorMessage === PREPARED_MATERIALS_REVIEW_MESSAGE) {
    return { phase: "failed", label: "Materiali da verificare", tone: "warning", detail: PREPARED_MATERIALS_REVIEW_MESSAGE };
  }
  if (app.status === "failed" || app.status === "cancelled" || app.submitConfirmation === "JOB_CLOSED") {
    return { phase: "failed", label: "Non inviata", tone: "warning", detail: "La preparazione o l'invio è stato fermato. Non è un rifiuto da parte dell'azienda." };
  }
  if (app.status === "ready_to_apply" && app.submitConfirmation === "NOT_SUBMITTED" && app.errorMessage === ROLLOUT_BUDGET_HELD_MESSAGE) {
    return { phase: "pending", label: "In attesa: limite giornaliero", tone: "warning", detail: ROLLOUT_BUDGET_HELD_MESSAGE };
  }
  if (app.status === "needs_user" && /^(?:Invio in attesa: )?Consenso privacy mancante\./.test(app.errorMessage ?? "")) {
    return { phase: "pending", label: "Consenso privacy necessario", tone: "warning", action: "privacy_consent",
      detail: "Nessun invio effettuato. Leggi l’informativa nelle Impostazioni e scegli se acconsentire. Il consenso alla candidatura e gli altri controlli restano necessari." };
  }
  const labels: Record<string, string> = {
    queued: "In coda", optimizing: "In preparazione", applying: "Invio in corso", submitting: "Invio in corso",
    awaiting_consent: "In attesa del tuo consenso", needs_answers: "Risposte necessarie", needs_session: "Collegamento necessario",
    ready_to_apply: "Pronta, non inviata",
  };
  return { phase: "pending", label: labels[app.status] ?? "Da completare", tone: "neutral", detail: "Non è ancora disponibile una conferma di invio." };
}
