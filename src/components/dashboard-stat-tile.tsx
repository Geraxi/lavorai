import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { areaPath, monotonePath } from "./ui-premium/chart-path";
import type { PeakKpiAccent } from "./ui-premium/peak-kpi";

/**
 * Dashboard KPI tile inspired by 21st KPI Stat Card: status-dot label,
 * large tabular value, optional 30-day sparkline, hairline surface.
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
      <span className="dash-stat-top">
        <span className="dash-stat-mark" aria-hidden>
          <span className="dash-stat-dot" />
          <span className="dash-stat-icon">{icon}</span>
        </span>
        <span className="dash-stat-total">{en ? "All time" : "Totale"}</span>
        <ArrowUpRight className="dash-stat-arrow" size={13} aria-hidden />
      </span>
      <span className="dash-stat-label">{label}</span>
      <span className="dash-stat-body">
        <strong className="dash-stat-value">{number.format(value)}</strong>
        {path ? (
          <svg className="dash-stat-spark" viewBox="0 0 80 25" preserveAspectRatio="none" aria-hidden>
            <path d={areaPath(path, points, 25)} fill="currentColor" opacity=".14" />
            <path d={path} fill="none" stroke="currentColor" strokeWidth="1.25" vectorEffect="non-scaling-stroke" />
          </svg>
        ) : null}
      </span>
      <span className="dash-stat-hint">{hint}</span>
      {values ? (
        <span className="dash-stat-history">
          <span className="dash-stat-period">{eventCount} <span aria-hidden>·</span> {en ? "30 days" : "30 gg"}</span>
        </span>
      ) : null}
    </Link>
  );
}
