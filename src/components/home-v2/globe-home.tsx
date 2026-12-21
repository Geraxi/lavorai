"use client";

/**
 * Home redesign — il globo come schermata principale, con le card della
 * dashboard che fluttuano ai lati (glass). Riusa il motore WebGL esistente
 * (DashboardGlobe, react-globe.gl/three) e il suo layer dati reale; la pelle è
 * "notte": earth-night, centrato sull'Italia, senza auto-rotazione.
 *
 * Layout: globo full-bleed al centro; a sinistra la hero copy + "Prossima
 * azione", a destra i KPI. Su mobile le card si impilano (sopra la hero e sopra
 * la nav). Tutte le metriche arrivano dal server (dashboard-metrics-shared).
 */

import dynamic from "next/dynamic";
import { useState } from "react";
import Link from "next/link";
import type { CityMarker } from "@/lib/dashboard-globe-data";
import type { GlobePin } from "@/components/dashboard-globe-shared";

const DashboardGlobe = dynamic(
  () => import("@/components/dashboard-globe").then((m) => m.DashboardGlobe),
  { ssr: false, loading: () => <div className="hv2-globe-loading"><span /></div> },
);

// Vista iniziale: Italia centrata, leggermente dall'alto. Su mobile il calcolo
// portrait avvicina ulteriormente (cap 3.2), quindi questo valore governa il desktop.
const ITALY_POV = { lat: 42.5, lng: 12.4, altitude: 1.3 };

type Kpis = {
  candidature: number;
  inviate: number;
  risposte: number;
  colloqui: number;
  offerte: number;
  opportunita: number;
};

type NextAction = { title: string; sub: string; cta: string; href: string };

export function GlobeHome({
  markers,
  subtitle,
  kpis,
  nextAction,
}: {
  markers: CityMarker[];
  subtitle: string;
  kpis: Kpis;
  nextAction: NextAction;
}) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  return (
    <div className="hv2-globe-wrap">
      <div className="hv2-stage">
        <DashboardGlobe
          markers={markers}
          filter="all"
          selectedKey={selectedKey}
          onSelect={setSelectedKey}
          onMore={(p: GlobePin) => setSelectedKey(p.key)}
          globeImageUrl="/textures/earth-night.jpg"
          atmosphereColor="#3b74c4"
          initialPov={ITALY_POV}
          autoRotate={false}
          ambient={2.25}
          keyLight={0.25}
        />
      </div>

      {/* Left: hero copy + next best action */}
      <div className="hv2-rail hv2-rail-left">
        <div className="hv2-hero-copy">
          <h1>La tua ricerca è attiva</h1>
          <p>{subtitle}</p>
          <Link href="/home/candidature" className="hv2-hero-btn">
            Elenco <span aria-hidden="true">→</span>
          </Link>
        </div>

        <section className="hv2-card hv2-next">
          <span className="hv2-card-eyebrow">Prossima azione</span>
          <strong className="hv2-next-title">{nextAction.title}</strong>
          <p className="hv2-next-sub">{nextAction.sub}</p>
          <Link href={nextAction.href} className="hv2-next-cta">
            {nextAction.cta} <span aria-hidden="true">→</span>
          </Link>
        </section>
      </div>

      {/* Right: search KPIs */}
      <div className="hv2-rail hv2-rail-right">
        <section className="hv2-card hv2-kpi-card">
          <span className="hv2-card-eyebrow">La tua ricerca</span>
          <div className="hv2-kpi-grid">
            <Kpi n={kpis.candidature} label="Candidature" />
            <Kpi n={kpis.inviate} label="Inviate" accent />
            <Kpi n={kpis.risposte} label="Risposte" />
            <Kpi n={kpis.colloqui} label="Colloqui" />
            <Kpi n={kpis.offerte} label="Offerte" />
            <Kpi n={kpis.opportunita} label="Opportunità" />
          </div>
        </section>
      </div>
    </div>
  );
}

function Kpi({ n, label, accent }: { n: number; label: string; accent?: boolean }) {
  return (
    <div className={`hv2-kpi${accent ? " accent" : ""}`}>
      <strong>{n}</strong>
      <span>{label}</span>
    </div>
  );
}
