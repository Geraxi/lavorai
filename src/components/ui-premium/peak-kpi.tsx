import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { areaPath, monotonePath } from "./chart-path";

export type PeakKpiAccent = "mint" | "amber" | "blue" | "cyan" | "violet" | "red";

type Props = {
  id?: string;
  metricId?: string;
  label: string;
  value: number | string;
  hint?: ReactNode;
  href?: string;
  icon?: ReactNode;
  accent?: PeakKpiAccent;
  color?: string;
  series?: number[] | null;
  chartLabel?: string;
  badge?: ReactNode;
  emptyLabel?: string;
  locale?: string;
  /** Existing admin chart can keep its own chart type and hover behavior. */
  visual?: ReactNode;
  overlay?: ReactNode;
  className?: string;
  valueCaption?: string;
};

/** Server-rendered, compact version of the supplied Peak Chart design.
 * Plot the account's own observations only, never the demo's series. */
export function PeakKpiCard({
  id, metricId, label, value, hint, href, icon, accent = "blue", color, series, chartLabel,
  badge, emptyLabel, locale = "it", visual, overlay, className, valueCaption,
}: Props) {
  const known = !!series && series.length > 1 && series.every(Number.isFinite);
  const max = known && series ? Math.max(...series) : 0;
  const min = known && series ? Math.min(0, ...series) : 0;
  const points = series && max > min
    ? series.map((v, i) => ({ x: 4 + 192 * i / (series.length - 1), y: 63 - 45 * (v - min) / (max - min) }))
    : [];
  const path = points.length > 0 ? monotonePath(points) : "";
  const last = points.at(-1);
  const gradient = id ? `peak-kpi-area-${id}` : null;
  const renderPlot = !!(visual || last || emptyLabel);
  const classes = ["peak-kpi-card", `accent-${accent}`, href && "is-link", !renderPlot && "is-static", (last || visual) && "has-history", overlay && "has-plot-overlay", className].filter(Boolean).join(" ");
  const style = color ? { "--peak-color": color } as CSSProperties : undefined;
  const body = (
    <>
      {renderPlot && <div className="peak-kpi-plot">
        {visual ? <div className="peak-kpi-visual">{visual}</div> : last ? (
          <svg viewBox="0 0 200 70" preserveAspectRatio="none" role="img" aria-label={chartLabel ?? label}>
            {gradient && <>
              <defs>
                <linearGradient id={gradient} x1="0%" x2="0%" y1="0%" y2="100%">
                  <stop offset="0%" stopColor="currentColor" stopOpacity=".43" />
                  <stop offset="100%" stopColor="currentColor" stopOpacity=".025" />
                </linearGradient>
              </defs>
              <path d={areaPath(path, points, 70)} fill={`url(#${gradient})`} />
            </>}
            <path className="peak-kpi-stroke" d={path} fill="none" stroke="currentColor" strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
          </svg>
        ) : <span className="peak-kpi-empty">{emptyLabel}</span>}
        {last && <span className="peak-kpi-dot" aria-hidden style={{ left: `${last.x / 2}%`, top: `${last.y / 70 * 100}%` }} />}
        {overlay}
      </div>}
      <div className="peak-kpi-top">
        <span className="peak-kpi-label">{label}</span>
        {icon && <span className="peak-kpi-icon" aria-hidden>{icon}</span>}
      </div>
      <div className="peak-kpi-reading">
        <strong className="peak-kpi-value" data-metric={metricId}>{typeof value === "number" ? value.toLocaleString(locale === "en" ? "en-GB" : "it-IT") : value}</strong>
        {valueCaption && <span className="peak-kpi-caption">{valueCaption}</span>}
      </div>
      {(hint || badge) && <div className="peak-kpi-footer">
        {hint && <span className="peak-kpi-hint">{hint}</span>}
        {badge && <span className="peak-kpi-badge">{badge}</span>}
      </div>}
    </>
  );
  return href
    ? <Link href={href} className={classes} style={style} data-kpi={id}>{body}</Link>
    : <div className={classes} style={style} data-kpi={id}>{body}</div>;
}

export function dailyPeakLabels(daily: number[] | null, label: string, locale: string) {
  const en = locale === "en";
  const known = !!daily && daily.length > 1 && daily.every((n) => Number.isFinite(n) && n >= 0);
  return {
    badge: known ? (en ? "Chart · 30 days" : "Grafico · 30 giorni") : (en ? "All time" : "Totale"),
    chartLabel: en ? `${label}: daily events over the last 30 days` : `${label}: eventi per giorno negli ultimi 30 giorni`,
    emptyLabel: known ? (en ? "No events in this period" : "Nessun evento nel periodo") : (en ? "No history available" : "Storico non disponibile"),
  };
}
