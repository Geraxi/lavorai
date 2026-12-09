import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import type { PeakKpiAccent } from "./ui-premium/peak-kpi";

export function DashboardStatTile({ id, label, value, href, icon, accent, daily, locale }: {
  id: string;
  label: string;
  value: number;
  href: string;
  icon: ReactNode;
  accent: PeakKpiAccent;
  daily: number[] | null;
  locale: string;
}) {
  const values = daily?.slice(-10);
  const known = values && values.length > 1 && values.every(n => Number.isFinite(n) && n >= 0);
  const peak = known ? Math.max(...values) : 0;
  return (
    <Link href={href} className={`dash-stat accent-${accent}`} data-kpi={id}>
      <span className="dash-stat-icon" aria-hidden>{icon}</span>
      <ArrowUpRight className="dash-stat-arrow" size={14} aria-hidden />
      <span className="dash-stat-label">{label}</span>
      <strong className="dash-stat-value">{value.toLocaleString(locale === "en" ? "en-GB" : "it-IT")}</strong>
      {values && peak > 0 && <span className="dash-stat-spark" aria-hidden>
        {values.map((n, i) => <i key={i} style={{ height: `${100 * n / peak}%` }} />)}
      </span>}
    </Link>
  );
}
