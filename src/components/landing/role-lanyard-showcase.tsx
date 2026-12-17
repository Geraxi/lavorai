"use client";

import { useMemo, useState } from "react";
import type { LanyardMember } from "@/components/ui/team-lanyard-rail";
import TeamLanyardRail from "@/components/ui/team-lanyard-rail";
import { rolePortraits } from "./role-lanyard-portraits";
import styles from "./role-lanyard-showcase.module.css";

type Label = (italian: string, english: string) => string;
type Pair = readonly [italian: string, english: string];
type Example = {
  id: string; name: string; role: string; company: string; tone: LanyardMember["tone"];
  focus: Pair; summary: Pair; experience: Pair; skills: readonly [Pair, Pair, Pair];
};

const examples: readonly Example[] = [
  { id: "product", name: "Giulia Rossi", role: "Product Designer", company: "Studio Linea", tone: 1,
    focus: ["Onboarding e prototipi accessibili.", "Onboarding and accessible prototypes."],
    summary: ["Progetto flussi semplici e accessibili, dal prototipo al rilascio.", "I design simple, accessible flows from prototype to launch."],
    experience: ["Ha progettato flussi di onboarding e prototipi con il team di sviluppo.", "Designed onboarding flows and prototypes with the engineering team."],
    skills: [["Figma","Figma"],["Prototipazione","Prototyping"],["Accessibilità","Accessibility"]] },
  { id: "front-end", name: "Luca Conti", role: "Frontend Engineer", company: "Studio Pixel", tone: 2,
    focus: ["Interfacce React e accessibilità.", "Accessible React interfaces."],
    summary: ["Sviluppo interfacce accessibili e componenti riutilizzabili in React.", "I build accessible interfaces and reusable React components."],
    experience: ["Ha realizzato componenti responsive e verificato i flussi con test end-to-end.", "Built responsive components and verified user flows with end-to-end tests."],
    skills: [["React","React"],["TypeScript","TypeScript"],["Playwright","Playwright"]] },
  { id: "data", name: "Sara Neri", role: "Data Analyst", company: "Nodo Analisi", tone: 3,
    focus: ["Analisi dei dati e dashboard.", "Data analysis and dashboards."],
    summary: ["Rendo leggibili i dati operativi con dashboard e analisi mirate.", "I make operational data easier to understand through dashboards and analysis."],
    experience: ["Ha unito dati di vendita e assistenza in dashboard usate dal team operativo.", "Combined sales and support data into dashboards used by the operations team."],
    skills: [["SQL","SQL"],["Excel","Excel"],["Power BI","Power BI"]] },
  { id: "research", name: "Elena Costa", role: "UX Researcher", company: "Traccia Digitale", tone: 4,
    focus: ["Interviste e test di usabilità.", "Interviews and usability testing."],
    summary: ["Studio dove si bloccano le persone e aiuto il team a scegliere cosa migliorare.", "I study where people get stuck and help teams decide what to improve."],
    experience: ["Ha condotto interviste e test di usabilità, condividendo i risultati con il team.", "Ran interviews and usability tests and shared findings with the team."],
    skills: [["Interviste","Interviews"],["Usabilità","Usability"],["Sintesi","Synthesis"]] },
  { id: "marketing", name: "Anna Serra", role: "Growth Marketer", company: "Studio Aurora", tone: 5,
    focus: ["Campagne e test sulle landing.", "Campaigns and landing-page tests."],
    summary: ["Misuro dove le campagne perdono utenti e testo nuovi messaggi sulle landing.", "I measure where campaigns lose users and test new landing-page messaging."],
    experience: ["Ha collegato le campagne ai dati di conversione e organizzato test delle pagine.", "Connected campaign and conversion data and organised landing-page tests."],
    skills: [["GA4","GA4"],["Test A/B","A/B tests"],["Copywriting","Copywriting"]] },
  { id: "sales", name: "Marco Villa", role: "Account Executive", company: "Studio Quadro", tone: 2,
    focus: ["Vendite B2B e demo di prodotto.", "B2B sales and product demos."],
    summary: ["Gestisco la trattativa B2B dai primi incontri alla proposta commerciale.", "I manage B2B deals from the first meeting to the commercial proposal."],
    experience: ["Ha condotto demo, documentato i bisogni dei clienti e preparato proposte.", "Led demos, documented customer needs and prepared proposals."],
    skills: [["CRM","CRM"],["Demo","Demos"],["Negoziazione","Negotiation"]] },
  { id: "operations", name: "Sofia Galli", role: "Operations Specialist", company: "Punto Operativo", tone: 1,
    focus: ["Processi, procedure e scadenze.", "Processes, procedures and deadlines."],
    summary: ["Organizzo procedure e scadenze per ridurre i passaggi manuali.", "I organise procedures and deadlines to reduce manual work."],
    experience: ["Ha standardizzato le checklist operative e aggiornato i report settimanali.", "Standardised operational checklists and updated weekly reporting."],
    skills: [["Excel","Excel"],["Processi","Processes"],["Report","Reporting"]] },
  { id: "customer", name: "Davide Riva", role: "Customer Success", company: "Studio Ponte", tone: 3,
    focus: ["Onboarding e supporto clienti.", "Onboarding and customer support."],
    summary: ["Aiuto i clienti ad adottare il prodotto e porto al team i problemi ricorrenti.", "I help customers adopt the product and relay recurring issues to the team."],
    experience: ["Ha guidato l’onboarding dei clienti e creato guide per risolvere i problemi più comuni.", "Led customer onboarding and wrote guides for common issues."],
    skills: [["Onboarding","Onboarding"],["Supporto","Support"],["Guide","Guides"]] },
];

export function RoleLanyardShowcase({ l }: { l: Label }) {
  const [last, setLast] = useState(0);
  const current = examples[last] ?? examples[0];
  const items = useMemo<LanyardMember[]>(() => examples.map((item, index) => ({
    id: item.id, name: item.name, role: item.role, team: l("Esempio LavorAI", "LavorAI sample"),
    image: rolePortraits[index], bio: l(...item.focus), tags: item.skills.map(skill => l(...skill)),
    links: [{ label: l("Vedi CV", "View CV"), href: "#landing-tailored-cv" }], tone: item.tone,
  })), [l]);

  return <div className={styles.demo} data-role-demo>
    <TeamLanyardRail items={items} className={styles.rail}
      eyebrow={l("Un CV su misura · Otto ruoli", "A tailored CV · Eight roles")}
      heading={l("Gira un badge. Guarda il CV per quel ruolo.", "Flip a badge. See the CV for that role.")}
      caption={l("Passa sui badge, tira il cordino o clicca per girarli.", "Brush along the rail, tug a badge or click to flip it.")}
      autoplay
      onActiveChange={(index) => { if (index !== null) setLast(index); }}
      onFlippedChange={(index) => { if (index !== null) setLast(index); }}
      labels={{
        flip: l("Clicca o premi Invio per girare il badge", "Click or press Enter to flip the badge"),
        back: l("Clicca di nuovo o premi Esc per tornare al fronte", "Click again or press Esc to turn it back"),
        show: l("Mostra", "Show"),
      }}
    />
    <article className={styles.document} id="landing-tailored-cv" aria-labelledby="landing-cv-name" data-role={current.id} tabIndex={-1}>
      <div className={styles.identity}>
        <span>{l("CV DI ESEMPIO", "SAMPLE CV")}</span>
        <h3 id="landing-cv-name">{current.name}</h3>
        <p>{current.role}</p>
      </div>
      <section><h4>{l("Profilo", "Profile")}</h4><p>{l(...current.summary)}</p></section>
      <section><h4>{l("Esperienza in evidenza", "Highlighted experience")}</h4><strong>{current.company}</strong><p>{l(...current.experience)}</p></section>
      <section><h4>{l("Competenze", "Skills")}</h4><p>{current.skills.map(skill => l(...skill)).join(" · ")}</p></section>
    </article>
  </div>;
}
