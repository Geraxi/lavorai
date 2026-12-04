import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { areaPath, monotonePath } from "@/components/ui-premium/chart-path";

export type DashboardKpiAccent = "mint" | "amber" | "blue" | "cyan" | "violet";

type Props = {
  id: string;
  label: string;
  value: number;
  hint: string;
  href: string;
  icon: LucideIcon;
  accent: DashboardKpiAccent;
  daily: number[] | null;
  locale: string;
};

/** Compact, server-rendered version of the supplied Peak Chart design.
 * Plot the account's daily event counts only, never the demo's series. */
export function DashboardPeakKpi({ id, label, value, hint, href, icon: Icon, accent, daily, locale }: Props) {
  const en = locale === "en";
  const knownHistory = !!daily && daily.length > 1 && daily.every((n) => Number.isFinite(n) && n >= 0);
  const max = knownHistory && daily ? Math.max(...daily) : 0;
  const points = daily && max > 0
    ? daily.map((v, i) => ({ x: 4 + 192 * i / (daily.length - 1), y: 29 - 23 * v / max }))
    : [];
  const path = points.length > 0 ? monotonePath(points) : "";
  const peak = points.find((p) => Math.abs(p.y - 6) < 0.001);
  const gradient = `dash-peak-area-${id}`;
  return (
    <Link href={href} className={`dash-peak-kpi accent-${accent}`} data-kpi={id}>
      <div className="dash-peak-top">
        <Icon size={15} strokeWidth={1.6} aria-hidden />
        <span>{knownHistory ? en ? "Chart · 30 days" : "Grafico · 30 giorni" : en ? "All time" : "Totale"}</span>
      </div>
      <div className="dash-peak-plot">
        {peak ? (
          <svg viewBox="0 0 200 34" preserveAspectRatio="none" role="img"
            aria-label={en ? `${label}: daily events over the last 30 days` : `${label}: eventi per giorno negli ultimi 30 giorni`}>
            <defs>
              <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity=".4" />
                <stop offset="100%" stopColor="currentColor" stopOpacity=".025" />
              </linearGradient>
            </defs>
            <path d={areaPath(path, points, 34)} fill={`url(#${gradient})`} />
            <path className="dash-peak-stroke" d={path} fill="none" stroke="currentColor" strokeWidth="1.7" vectorEffect="non-scaling-stroke" />
            <circle className="dash-peak-dot" cx={peak.x} cy={peak.y} r="2.4" fill="currentColor" />
          </svg>
        ) : (
          <span className="dash-peak-empty">{knownHistory
            ? en ? "No events in this period" : "Nessun evento nel periodo"
            : en ? "No history available" : "Storico non disponibile"}</span>
        )}
      </div>
      <span className="dash-peak-label">{label}</span>
      <strong className="dash-peak-value">{value.toLocaleString(en ? "en-GB" : "it-IT")}</strong>
      <span className="dash-peak-hint">{hint}</span>
    </Link>
  );
}
