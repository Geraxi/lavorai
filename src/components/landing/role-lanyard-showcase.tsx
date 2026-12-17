"use client";

import { useState } from "react";
import { ArrowDownRight, Component, FileText, PenTool, Search } from "lucide-react";
import styles from "./role-lanyard-showcase.module.css";

type Label = (italian: string, english: string) => string;
type Bilingual = readonly [italian: string, english: string];

const evidence = {
  product: ["Ha progettato flussi di onboarding e prototipi in collaborazione con il team di sviluppo.", "Designed onboarding flows and prototypes with the engineering team."],
  research: ["Ha condotto interviste e test di usabilità, sintetizzando i risultati per il team.", "Ran interviews and usability tests, then shared the findings with the team."],
  systems: ["Ha documentato componenti riutilizzabili e criteri di accessibilità nel design system.", "Documented reusable components and accessibility criteria in the design system."],
} as const satisfies Record<string, Bilingual>;

const roles = [
  {
    id: "product", role: "Product Designer", icon: PenTool,
    focus: ["Onboarding e prototipi", "Onboarding and prototypes"],
    profile: ["Progetto flussi semplici e accessibili, dal primo prototipo al rilascio, insieme al team di sviluppo.", "I design simple, accessible flows from first prototype to launch, working with engineering."],
    order: ["product", "research", "systems"], skills: [["Figma", "Figma"], ["Prototipazione", "Prototyping"], ["Accessibilità", "Accessibility"]],
  },
  {
    id: "research", role: "UX Researcher", icon: Search,
    focus: ["Interviste e test", "Interviews and testing"],
    profile: ["Uso interviste e test di usabilità per capire dove le persone si bloccano e aiutare il team a scegliere cosa migliorare.", "I use interviews and usability tests to learn where people get stuck and help teams decide what to improve."],
    order: ["research", "product", "systems"], skills: [["Interviste", "Interviews"], ["Test di usabilità", "Usability testing"], ["Sintesi dei risultati", "Research synthesis"]],
  },
  {
    id: "systems", role: "Design Systems Designer", icon: Component,
    focus: ["Componenti e accessibilità", "Components and accessibility"],
    profile: ["Documento componenti riutilizzabili e criteri di accessibilità per rendere le interfacce coerenti.", "I document reusable components and accessibility criteria to keep interfaces consistent."],
    order: ["systems", "product", "research"], skills: [["Figma", "Figma"], ["Design system", "Design systems"], ["Accessibilità", "Accessibility"]],
  },
] as const;

export function RoleLanyardShowcase({ l }: { l: Label }) {
  const [selected, setSelected] = useState<0 | 1 | 2>(0);
  const [flipped, setFlipped] = useState(false);
  const current = roles[selected];
  const localized = (value: Bilingual) => l(...value);
  return (
    <div className={styles.demo} data-role-demo>
      <div className={styles.choices}>
        <span className={styles.kicker}>{l("PROVA CON UN RUOLO", "TRY A ROLE")}</span>
        <div className={styles.rail} role="group" aria-label={l("Ruoli di esempio", "Example roles")}>
          {roles.map((item, index) => {
            const active = selected === index;
            const back = active && flipped;
            const RoleIcon = item.icon;
            const ordinal = String(index + 1).padStart(2, "0");
            return (
              <button key={item.id} type="button" className={styles.badge} data-tone={item.id}
                data-face={back ? "back" : "front"} aria-pressed={active} aria-controls="landing-tailored-cv" aria-label={item.role}
                onClick={() => {
                  if (active) setFlipped(!flipped);
                  else { setSelected(index as 0 | 1 | 2); setFlipped(true); }
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && back) { event.stopPropagation(); setFlipped(false); }
                }}>
                <span className={styles.ribbon} aria-hidden="true" />
                <span className={styles.clip} aria-hidden="true" />
                <span className={styles.flip} aria-hidden="true">
                  <span className={`${styles.face} ${styles.front}`}>
                    <span className={styles.mark}><RoleIcon size={20} strokeWidth={1.6} /><span>{ordinal}</span></span>
                    <strong>{item.role}</strong>
                    <span className={styles.badgeFoot}>{l("RUOLO", "ROLE")} <ArrowDownRight size={13} /></span>
                  </span>
                  <span className={`${styles.face} ${styles.back}`}>
                    <span className={styles.mark}><FileText size={19} strokeWidth={1.6} /><span>{ordinal}</span></span>
                    <strong>{localized(item.focus)}</strong>
                    <span className={styles.badgeFoot}>{l("NEL CV", "ON THE CV")} <ArrowDownRight size={13} /></span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <p className={styles.caption}>{l("Stesso profilo, esperienze in un ordine diverso. In primo piano ciò che conta per il ruolo.", "Same profile, different order. The most relevant experience comes first.")}</p>
      </div>
      <div className={styles.documentWrap} data-tone={current.id}>
        <article className={styles.document} id="landing-tailored-cv" aria-labelledby="landing-cv-name">
          <div className={styles.docLabel}><FileText size={13} aria-hidden="true" />{l("CV DI ESEMPIO", "SAMPLE CV")}</div>
          <div className={styles.identity}>
            <h3 id="landing-cv-name">Giulia Rossi</h3>
            <p aria-live="polite">{current.role}</p>
          </div>
          <section><h4>{l("Profilo", "Profile")}</h4><p>{localized(current.profile)}</p></section>
          <section>
            <h4>{l("Esperienza", "Experience")}</h4>
            <div className={styles.employer}><strong>Product Designer, Studio Linea</strong><span>2022–2026</span></div>
            <ul>{current.order.map((key) => <li key={key} data-evidence={key}>{localized(evidence[key])}</li>)}</ul>
          </section>
          <section>
            <h4>{l("Competenze", "Skills")}</h4>
            <p>{current.skills.map(localized).join(" · ")}</p>
          </section>
          <section><h4>{l("Formazione", "Education")}</h4><p>{l("Laurea in Design della comunicazione", "BA in Communication Design")}</p></section>
        </article>
      </div>
    </div>
  );
}
