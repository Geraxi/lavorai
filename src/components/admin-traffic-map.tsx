"use client";

import { rangeLabelLong } from "@/components/admin-range";
import dynamic from "next/dynamic";
import { useState } from "react";
import { Globe as GlobeIcon, List as ListIcon, MapPin } from "lucide-react";
import { centroidOf } from "@/lib/country-centroids";
import { TrafficCountryFlag } from "./traffic-country-flag";

const AdminTrafficGlobe = dynamic(() => import("./admin-traffic-globe").then((m) => m.AdminTrafficGlobe), {
  ssr: false,
  loading: () => (
    <div style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", color: "var(--fg-subtle)", fontSize: 12 }}>Caricamento globo…</div>
  ),
});

interface Row {
  country: string | null;
  count: number;
}
export interface RegionRow {
  key: string;
  name: string;
  lat: number;
  lng: number;
  count: number;
  topCities: string[];
}

const PAGE_SIZE = 8;
const number = new Intl.NumberFormat("it-IT");

export function AdminTrafficMap({ rows, regions = [], regionsUnresolved = 0, days = 7 }: { rows: Row[]; regions?: RegionRow[]; regionsUnresolved?: number; days?: number }) {
  const [mode, setMode] = useState<"map" | "list" | "regions">("map");
  const [page, setPage] = useState(0);
  const countries = [...rows].sort((a, b) => b.count - a.count);
  const total = countries.reduce((sum, row) => sum + row.count, 0) || 1;
  const regionTotal = regions.reduce((sum, row) => sum + row.count, 0) + regionsUnresolved || 1;
  const entries = mode === "regions" ? regions.map(row => ({ key: row.key, label: row.name, notes: row.topCities.join(" · "), code: null, count: row.count })) :
    countries.map(row => ({ key: row.country ?? "unknown", label: centroidOf(row.country)?.name ?? row.country ?? "Sconosciuto", notes: "", code: row.country, count: row.count }));
  const pages = Math.ceil(entries.length / PAGE_SIZE);
  const current = Math.min(page, Math.max(0, pages - 1));
  const first = current * PAGE_SIZE;
  const switchMode = (next: typeof mode) => { setMode(next); setPage(0); };
  return (
    <section className="traffic-geo" aria-labelledby="traffic-geo-title">
      <header className="traffic-panel-heading">
        <div>
          <h2 id="traffic-geo-title">Provenienza delle visite</h2>
          <p>{rangeLabelLong(days)}</p>
        </div>
        <div className="traffic-modes" role="group" aria-label="Vista geografica">
          <ViewButton active={mode === "list"} onClick={() => switchMode("list")} icon={<ListIcon size={14} aria-hidden />}>Paesi</ViewButton>
          <ViewButton active={mode === "map"} onClick={() => switchMode("map")} icon={<GlobeIcon size={14} aria-hidden />}>Mappa</ViewButton>
          <ViewButton active={mode === "regions"} onClick={() => switchMode("regions")} icon={<MapPin size={14} aria-hidden />}>Regioni IT</ViewButton>
        </div>
      </header>
      <div className={mode === "map" ? "traffic-geo-layout has-globe" : "traffic-geo-layout"}>
        {mode === "map" && <div className="traffic-globe" role="region" aria-label="Globo delle visite"><AdminTrafficGlobe rows={rows} regions={regions} compact /></div>}
        <div className="traffic-geo-list">
          {entries.length ? (
            <table className="traffic-country-table">
              <caption className="sr-only">{mode === "regions" ? "Visite dall’Italia per regione" : "Visite per paese"}</caption>
              <thead><tr><th scope="col">{mode === "regions" ? "Regione" : "Paese"}</th><th scope="col">Visite</th><th scope="col">Quota</th></tr></thead>
              <tbody>
                {entries.slice(first, first + PAGE_SIZE).map(entry => (
                  <tr key={entry.key}>
                    <th scope="row">
                      <span className="traffic-country-name">
                        <TrafficCountryFlag code={entry.code} />
                        <span>{entry.label}</span>
                      </span>
                      {entry.notes && <small>{entry.notes}</small>}
                    </th>
                    <td>{number.format(entry.count)}</td>
                    <td>{Math.round(entry.count / (mode === "regions" ? regionTotal : total) * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="traffic-empty">{mode === "regions" ? "Nessuna visita italiana con regione nota nel periodo." : "Nessuna visita con paese noto nel periodo."}</p>}
          {mode === "regions" && regionsUnresolved > 0 && <p className="traffic-empty">{number.format(regionsUnresolved)} visite italiane senza regione nota.</p>}
          {pages > 1 && <nav className="traffic-country-pager" aria-label="Pagine della classifica geografica">
            <span aria-live="polite">{first + 1}–{Math.min(first + PAGE_SIZE, entries.length)} di {entries.length}</span>
            <div>
              <button type="button" className="adm-btn" aria-label="Pagina precedente" disabled={current === 0} onClick={() => setPage(current - 1)}>‹</button>
              <button type="button" className="adm-btn" aria-label="Pagina successiva" disabled={current + 1 === pages} onClick={() => setPage(current + 1)}>›</button>
            </div>
          </nav>}
        </div>
      </div>
    </section>
  );
}

function ViewButton({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return <button type="button" aria-pressed={active} onClick={onClick}>{icon}{children}</button>;
}
