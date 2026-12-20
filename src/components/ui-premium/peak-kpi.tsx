import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { peakChartCurve } from "./chart-path";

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

/** Louis Studios’ supplied Peak Chart, adapted to a compact, server-rendered KPI.
 * No sample metrics, synthetic curves or continuous animation. */
export function PeakKpiCard({
  id, metricId, label, value, hint, href, icon, accent = "blue", color, series, chartLabel,
  badge, emptyLabel, locale = "it", visual, overlay, className, valueCaption,
}: Props) {
  const curve = series ? peakChartCurve(series) : null;
  const gradient = id ? `peak-kpi-line-${id}` : null;
  const renderPlot = !!(visual || curve || emptyLabel);
  const classes = ["peak-kpi-card", `accent-${accent}`, href && "is-link", !renderPlot && "is-static", (curve || visual) && "has-history", overlay && "has-plot-overlay", className].filter(Boolean).join(" ");
  const style = color ? { "--peak-color": color } as CSSProperties : undefined;
  const peak = curve?.peak;
  // Original stroke falloff, scaled to the compact viewbox. A quiet floor
  // keeps the earlier and later parts of the real series visible.
  const stops = peak && gradient ? Array.from({ length: 11 }, (_, i) => i / 10) : null;
  const body = (
    <>
      <span className="peak-kpi-field" aria-hidden="true" />
      <div className="peak-kpi-top">
        <span className="peak-kpi-label">{label}</span>
        <span className="peak-kpi-icon" aria-hidden>
          {icon ?? <svg className="workspace-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h16M8 16v-4m4 4V8m4 8V5" /></svg>}
        </span>
      </div>
      <div className="peak-kpi-main">
        <div className="peak-kpi-reading">
          <strong className="peak-kpi-value" data-metric={metricId}>{typeof value === "number" ? value.toLocaleString(locale === "en" ? "en-GB" : "it-IT") : value}</strong>
          {valueCaption && <span className="peak-kpi-caption">{valueCaption}</span>}
        </div>
        {renderPlot && <div className="peak-kpi-plot">
          {visual ? <div className="peak-kpi-visual">{visual}</div> : curve ? (
            <svg viewBox="0 0 200 47" preserveAspectRatio="none" role="img" aria-label={chartLabel ?? label}>
              {stops && peak && <defs>
                <linearGradient id={gradient!} gradientUnits="userSpaceOnUse" x1="0" x2="200" y1="0" y2="0">
                  {stops.map(t => <stop key={t} offset={t} stopColor="currentColor"
                    stopOpacity={.23 + .77 * Math.exp(-Math.pow(Math.abs(t * 200 - peak.x) / 40, 1.44))} />)}
                </linearGradient>
              </defs>}
              <path className="peak-kpi-stroke" d={curve.path} fill="none" stroke={stops ? `url(#${gradient})` : "currentColor"} strokeWidth="1.85" vectorEffect="non-scaling-stroke" />
            </svg>
          ) : <span className="peak-kpi-empty">{emptyLabel}</span>}
          {peak && <span className="peak-kpi-dot" aria-hidden style={{ left: `${peak.x / 2}%`, top: `${peak.y / 47 * 100}%` }} />}
          {overlay}
        </div>}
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
  const hasActivity = known && daily.some(n => n !== 0);
  return {
    badge: hasActivity ? (en ? "Chart · 30 days" : "Grafico · 30 giorni") : (en ? "All time" : "Totale"),
    chartLabel: en ? `${label}: daily events over the last 30 days` : `${label}: eventi per giorno negli ultimi 30 giorni`,
    emptyLabel: known ? (en ? "No events in this period" : "Nessun evento nel periodo") : (en ? "No history available" : "Storico non disponibile"),
  };
}
