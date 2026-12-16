import type { ReactNode } from "react";
import { PeakKpiCard, type PeakKpiAccent } from "./ui-premium/peak-kpi";

/** The dashboard keeps lifetime totals, with the real 30-day history separate. */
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
  const values = daily?.length === 30 && daily.every(n => Number.isSafeInteger(n) && n >= 0) ? daily : null;
  const total = values?.reduce((sum, n) => sum + n, 0) ?? 0;
  const eventCount = new Intl.NumberFormat(en ? "en-GB" : "it-IT").format(total);
  const eventLabel = en ? (total === 1 ? "event" : "events") : (total === 1 ? "evento" : "eventi");
  return (
    <PeakKpiCard
      id={id} label={label} value={value} hint={hint} href={href} icon={icon} accent={accent}
      series={values} locale={locale} className="dash-stat" valueCaption={en ? "All time" : "Totale"}
      chartLabel={en ? `${label}: daily events over the last 30 days` : `${label}: eventi per giorno negli ultimi 30 giorni`}
      badge={values && <span className="dash-stat-period">{`${eventCount} ${eventLabel} `}<span aria-hidden>·</span> {en ? "30 days" : "30 gg"}</span>}
    />
  );
}
