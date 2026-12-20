import Link from "next/link";
import type { AdminPreferenceMetrics } from "@/lib/admin-preference-metrics";
import type { ReactNode } from "react";
import { FunnelBar, Kpi } from "../_ui";

const number = (value: number) => value.toLocaleString("it-IT");
const percent = (value: number) => `${value.toLocaleString("it-IT", { maximumFractionDigits: 1 })}%`;
const pageSize = 4;
type Query = Record<string, string | undefined>;
type PageKey = "rolesPage" | "areasPage";

export function AdminPreferenceKpis({ metrics: m, includeTest, actions, query = {} }: { metrics: AdminPreferenceMetrics & { excludedInternalUsers?: number }; includeTest: boolean; actions?: ReactNode; query?: Query }) {
  return <section id="preferenze" className="adm-card product-preferences" aria-labelledby="desired-preferences-title">
    <div className="product-preference-head">
      <div className="product-section-heading">
        <span className="product-eyebrow">Tutti gli iscritti</span>
        <h2 id="desired-preferences-title" className="adm-card-title">Dove vogliono candidarsi</h2>
        <p className="adm-card-sub"><b>{number(m.totalUsers)} utenti distinti</b>, iscritti in qualsiasi data. {includeTest
          ? `Inclusi ${number(m.realUsers)} utenti reali e ${number(m.internalUsers)} account interni/test.`
          : `${number(m.excludedInternalUsers ?? 0)} account interni/test esclusi.`}</p>
      </div>
      {actions}
    </div>
    <div className="product-preference-kpis">
      <Kpi label="Preferenze compilate" value={percent(m.coveragePercent)} sub={`${number(m.withRoles)} utenti con almeno una voce`} tone="good" />
      <Kpi label="Senza preferenze di ruolo" value={number(m.withoutRoles)} sub={`${percent(m.totalUsers ? m.withoutRoles / m.totalUsers * 100 : 0)} della base`} tone={m.withoutRoles ? "warn" : undefined} />
      <Kpi label="Copertura classificazione" value={percent(m.classificationPercent)} sub={`${number(m.classifiedUsers)} utenti con un ruolo riconosciuto`} />
      <Kpi label="Settori desiderati" value="Non raccolti" sub={`${number(m.sectors.missingUsers)} utenti senza settore dichiarato`} />
    </div>
    <div className="product-rankings">
      <Distribution id="ruoli" pageKey="rolesPage" title="Ruoli salvati nelle preferenze" rows={m.roles.map(row => ({ ...row, label: row.role }))} total={m.totalUsers} label="Ruolo" query={query}
        empty={m.totalUsers ? "Nessun ruolo riconosciuto nel catalogo." : "Nessun utente nella base selezionata."} />
      <Distribution id="aree" pageKey="areasPage" title="Aree professionali derivate dai ruoli" rows={m.areas.map(row => ({ ...row, label: row.area }))} total={m.totalUsers} label="Area derivata" query={query}
        empty="Nessuna area classificabile dai ruoli salvati." />
    </div>
    <p className="product-note">Utenti distinti · % su tutta la base, inclusi quelli senza preferenze. Ogni utente può apparire in più righe. Le aree sono derivate dal catalogo, non settori scelti.</p>
    <details className="product-method">
      <summary>Copertura e metodo di classificazione</summary>
      <p>Senza ruoli: {number(m.missingPreferences)} senza preferenze salvate; {number(m.emptyRoles)} con elenco vuoto o soli spazi; {number(m.invalidWithoutRoles)} con dati non validi e nessun ruolo utilizzabile.
        {m.invalidRoleData > 0 && <> Dati da verificare: {number(m.invalidRoleData)} utenti con JSON o voci non validi; eventuali voci valide sono conteggiate.</>}
      </p>
      <p>Non classificati: {number(m.unclassifiedUsers)} utenti ({percent(m.totalUsers ? m.unclassifiedUsers / m.totalUsers * 100 : 0)}) con almeno una voce fuori catalogo; {number(m.unclassifiedOnlyUsers)} con sole voci fuori catalogo. {number(m.unclassifiedPairs)} coppie utente-voce non classificate.</p>
      <p>Catalogo v1: confronto esatto dopo normalizzazione di maiuscole, spazi e Unicode. Sinonimi, lingue e titoli composti non sono accorpati. Non mostriamo il testo delle voci sconosciute. La somma può superare il 100%: ciascun utente conta una sola volta per ruolo o area.</p>
      <p>Contano solo le preferenze attuali, non il CV o gli invii. I suggerimenti AI salvati nell&apos;onboarding non sono distinguibili dagli inserimenti manuali. Settori dichiarati: 0 su {number(m.totalUsers)}, non vengono dedotti.</p>
    </details>
  </section>;
}

function Distribution({ rows, total, label, title, id, query, pageKey, empty }: {
  rows: { label: string; users: number; percent: number }[]; total: number; label: string; title: string; id: string; query: Query; pageKey: PageKey; empty: string;
}) {
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const rawPage = query[pageKey];
  const page = typeof rawPage === "string" && /^\d{1,8}$/.test(rawPage) ? Math.min(pageCount, Math.max(1, Number(rawPage))) : 1;
  const start = (page - 1) * pageSize;
  function pageHref(target: number) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (typeof value !== "string") continue;
      if ((key === "rolesPage" || key === "areasPage") && !/^\d{1,8}$/.test(value)) continue;
      params.set(key, value);
    }
    if (target > 1) params.set(pageKey, String(target)); else params.delete(pageKey);
    return `/admin/product?${params.toString()}#${id}`;
  }
  return <section id={id} className="product-ranking" aria-labelledby={`${id}-heading`}>
    <div className="product-rank-head">
      <h3 id={`${id}-heading`}>{title}</h3>
      {pageCount > 1 && <nav aria-label={`Pagine: ${label}`} className="product-pager">
        {page > 1 && <Link href={pageHref(page - 1)} scroll={false} aria-label={`Pagina precedente: ${label}`}>←</Link>}
        <span>{page} / {pageCount}</span>
        {page < pageCount && <Link href={pageHref(page + 1)} scroll={false} aria-label={`Pagina successiva: ${label}`}>→</Link>}
      </nav>}
    </div>
    {rows.length ? <ul aria-label={label}>{rows.slice(start, start + pageSize).map(row => <li key={row.label}>
      <FunnelBar label={row.label} value={row.users} max={total} pct={percent(row.percent)} color={pageKey === "rolesPage" ? "hsl(var(--primary))" : "#7c83fa"} />
    </li>)}</ul> : <p className="product-note">{empty}</p>}
  </section>;
}
