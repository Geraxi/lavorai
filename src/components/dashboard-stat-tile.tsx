import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { areaPath, monotonePath } from "./ui-premium/chart-path";
import type { PeakKpiAccent } from "./ui-premium/peak-kpi";

/**
 * Dashboard KPI tile: prominent value, optional historical plot, and a quiet
 * evidence footer. The linked route and the underlying counts are unchanged.
 */
export function DashboardStatTile({ id, label, value, hint, href, icon, accent, daily, locale }: {
  id: string;
  label: string;
  value: number;
  hint: string;
  href: string;
  icon: ReactNode;
  accent: PeakKpiAccent;
  daily: number[] | null;
  locale: string;
}) {
  const en = locale === "en";
  const number = new Intl.NumberFormat(en ? "en-GB" : "it-IT");
  const values = daily?.length === 30 && daily.every(n => Number.isSafeInteger(n) && n >= 0) ? daily : null;
  const total = values?.reduce((sum, n) => sum + n, 0) ?? 0;
  const max = values ? Math.max(...values) : 0;
  const points = values && max > 0
    ? values.map((n, i) => ({ x: 2 + 76 * i / (values.length - 1), y: 22 - 19 * n / max }))
    : [];
  const path = points.length ? monotonePath(points) : "";
  const eventCount = en ? `${number.format(total)} ${total === 1 ? "event" : "events"}` : `${number.format(total)} ${total === 1 ? "evento" : "eventi"}`;
  return (
    <Link href={href} className={`dash-stat accent-${accent}`} data-kpi={id}>
      <span className="dash-stat-heading">
        <span className="dash-stat-label">{label}</span>
        <span className="dash-stat-icon" aria-hidden>{icon}</span>
      </span>
      <span className="dash-stat-figure">
        <span className="dash-stat-reading">
          <strong className="dash-stat-value">{number.format(value)}</strong>
          <span className="dash-stat-total">{en ? "All time" : "Totale"}</span>
        </span>
        {path ? (
          <svg className="dash-stat-spark" viewBox="0 0 80 25" preserveAspectRatio="none" aria-hidden>
            <path d={areaPath(path, points, 25)} fill="currentColor" opacity=".21" />
            <path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          </svg>
        ) : null}
      </span>
      <span className="dash-stat-footer">
        <span className="dash-stat-explanation">
          <span className="dash-stat-hint">{hint}</span>
          {values ? <span className="dash-stat-period">{eventCount} <span aria-hidden>·</span> {en ? "30 days" : "30 gg"}</span> : null}
        </span>
        <ArrowUpRight className="dash-stat-arrow" size={14} aria-hidden />
      </span>
    </Link>
  );
}
