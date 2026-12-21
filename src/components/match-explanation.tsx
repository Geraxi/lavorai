import type { MatchExplanation as Explanation } from "@/lib/match-explanation";
import { Icon } from "@/components/design/icon";
import { SectionHeader, InfoNote, ChipGroup, Checklist } from "@/components/ui-premium/primitives";

export function MatchExplanation({ explanation, en }: { explanation: Explanation; en: boolean }) {
  const tr = (a: string, b: string) => (en ? a : b);
  return (
    <section className="workspace-panel match-explanation">
      <SectionHeader
        tone="violet"
        icon="sparkles"
        eyebrow={tr("Match", "Affinità")}
        title={tr("Why this role?", "Perché questo ruolo?")}
      />
      <div className="ui-stack">
        <InfoNote icon="alert-circle">
          {tr(
            "The score estimates text overlap with your CV — not a hiring probability or a full requirement check.",
            "Il punteggio stima la corrispondenza testuale con il CV: non è una probabilità di assunzione né una verifica completa dei requisiti.",
          )}
        </InfoNote>

        <div className="ui-field">
          <span className="ui-field-label"><Icon name="check" size={13} aria-hidden />{tr("CV skills mentioned", "Competenze del CV citate")}</span>
          {!explanation.hasProfile ? (
            <InfoNote icon="upload">{tr("Upload a CV to compare.", "Carica un CV per confrontare.")}</InfoNote>
          ) : explanation.matchedSkills.length ? (
            <ChipGroup items={explanation.matchedSkills} tone="mint" icon="check" ariaLabel={tr("CV skills mentioned", "Competenze del CV citate")} />
          ) : (
            <InfoNote icon="circle">{tr("No exact skill mentions found.", "Nessuna competenza citata esattamente.")}</InfoNote>
          )}
        </div>

        {!!explanation.missingEvidence.length && (
          <div className="ui-field">
            <span className="ui-field-label"><Icon name="alert-circle" size={13} aria-hidden />{tr("Required skills without CV evidence", "Competenze richieste senza riscontro nel CV")}</span>
            <ChipGroup items={explanation.missingEvidence} tone="amber" ariaLabel={tr("Required skills without CV evidence", "Competenze richieste senza riscontro nel CV")} />
            <small className="workspace-muted">{tr("Check or update your CV; absence is not proof you lack the skill.", "Verifica o aggiorna il CV: l'assenza non prova che manchi la competenza.")}</small>
          </div>
        )}

        <div className="ui-field">
          <span className="ui-field-label"><Icon name="file-text" size={13} aria-hidden />{tr("Requirements to verify in the listing", "Requisiti da verificare nell'annuncio")}</span>
          {explanation.requirements.length ? (
            <Checklist items={explanation.requirements} />
          ) : (
            <InfoNote icon="circle">{tr("No explicit requirement extracted. Read the full listing; this does not mean there are none.", "Nessun requisito esplicito estratto. Leggi l'annuncio completo: non significa che non ci siano requisiti.")}</InfoNote>
          )}
        </div>
      </div>
    </section>
  );
}
