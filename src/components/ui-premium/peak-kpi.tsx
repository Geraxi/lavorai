import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { areaPath, monotonePath } from "./chart-path";

export type PeakKpiAccent = "mint" | "amber" | "blue" | "cyan" | "violet" | "red";

type Props = {
  id?: string;
  metricId?: string;
  statId?: string;
  density?: "standard" | "compact";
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
};

/** Server-rendered, compact version of the supplied Peak Chart design.
 * Plot the account's own observations only, never the demo's series. */
export function PeakKpiCard({
  id, metricId, statId, density = "standard", label, value, hint, href, icon, accent = "blue", color, series, chartLabel,
  badge, emptyLabel, locale = "it", visual, overlay,
}: Props) {
  const displayValue = typeof value === "number" ? value.toLocaleString(locale === "en" ? "en-GB" : "it-IT") : value;
  const style = color ? { "--peak-color": color } as CSSProperties : undefined;
  if (density === "compact") {
    const classes = ["peak-kpi-card", "is-compact", `accent-${accent}`, href && "is-link"].filter(Boolean).join(" ");
    const body = (
      <>
        {icon && <span className="peak-compact-icon" aria-hidden>{icon}</span>}
        <div className="peak-compact-copy">
          <div className="peak-compact-heading">
            <strong className="peak-kpi-value" data-metric={metricId}>{displayValue}</strong>
            {hint && <span className="peak-compact-label">{label}</span>}
          </div>
          <span className={hint ? "peak-compact-hint" : "peak-compact-subtitle"}>{hint ?? label}</span>
        </div>
      </>
    );
    return href
      ? <Link href={href} className={classes} style={style} data-kpi={id} data-stat={statId}>{body}</Link>
      : <div className={classes} style={style} data-kpi={id} data-stat={statId}>{body}</div>;
  }
  const known = !!series && series.length > 1 && series.every(Number.isFinite);
  const max = known && series ? Math.max(...series) : 0;
  const min = known && series ? Math.min(0, ...series) : 0;
  const points = series && max > min
    ? series.map((v, i) => ({ x: 4 + 192 * i / (series.length - 1), y: 29 - 23 * (v - min) / (max - min) }))
    : [];
  const path = points.length > 0 ? monotonePath(points) : "";
  const peak = points.find((p) => Math.abs(p.y - 6) < 0.001);
  const gradient = id ? `peak-kpi-area-${id}` : null;
  const renderPlot = !!(visual || peak || emptyLabel);
  const classes = ["peak-kpi-card", `accent-${accent}`, href && "is-link", !renderPlot && "is-static"].filter(Boolean).join(" ");
  const body = (
    <>
      {(icon || badge) && <div className="peak-kpi-top">{icon}{badge && <span>{badge}</span>}</div>}
      {renderPlot && <div className="peak-kpi-plot">
        {visual ? <div className="peak-kpi-visual">{visual}</div> : peak ? (
          <svg viewBox="0 0 200 34" preserveAspectRatio="none" role="img" aria-label={chartLabel ?? label}>
            {gradient && <>
              <defs>
                <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="currentColor" stopOpacity=".4" />
                  <stop offset="100%" stopColor="currentColor" stopOpacity=".025" />
                </linearGradient>
              </defs>
              <path d={areaPath(path, points, 34)} fill={`url(#${gradient})`} />
            </>}
            <path className="peak-kpi-stroke" d={path} fill="none" stroke="currentColor" strokeWidth="1.7" vectorEffect="non-scaling-stroke" />
            <circle className="peak-kpi-dot" cx={peak.x} cy={peak.y} r="2.4" fill="currentColor" />
          </svg>
        ) : <span className="peak-kpi-empty">{emptyLabel}</span>}
        {overlay}
      </div>}
      <span className="peak-kpi-label">{label}</span>
      <strong className="peak-kpi-value" data-metric={metricId}>{displayValue}</strong>
      {hint && <span className="peak-kpi-hint">{hint}</span>}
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
