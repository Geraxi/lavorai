"use client";

import { useState } from "react";
import { niceMax } from "./ui-premium/chart-path";
import type { TrendBucket } from "./ui-premium/trend-chart";

export type DashboardWeek = TrendBucket & { sent: number; replies: number };

export function DashboardActivityChart({ weeks, locale }: { weeks: DashboardWeek[]; locale: string }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const active = hovered ?? focused ?? selected;
  const en = locale === "en";
  const sentLabel = en ? "Confirmed sends" : "Invii confermati";
  const replyLabel = en ? "Replies" : "Risposte";
  const fmt = new Intl.DateTimeFormat(en ? "en-GB" : "it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
  const num = new Intl.NumberFormat(en ? "en-GB" : "it-IT");
  const date = (iso: string) => fmt.format(new Date(`${iso}T00:00:00Z`));
  const range = ({ start, end }: DashboardWeek) => start === end ? date(end) : `${date(start)} – ${date(end)}`;
  const max = Math.max(2, Math.ceil(niceMax(Math.max(0, ...weeks.flatMap(w => [w.sent, w.replies]))) / 2) * 2);
  const picked = active === null ? null : weeks[active];
  return (
    <div className="dash-chart" role="group" aria-label={en ? "Weekly activity" : "Attività settimanale"} onKeyDown={e => {
      if (e.key === "Escape") { setHovered(null); setFocused(null); setSelected(null); }
    }}>
      <div className="dash-chart-meta">
        <span className="dash-chart-range">{picked ? range(picked) : en ? `Last ${weeks.length} weeks` : `Ultime ${weeks.length} settimane`}</span>
        <span className="dash-chart-key"><i className="is-sent" />{sentLabel}{picked && <b>{num.format(picked.sent)}</b>}</span>
        <span className="dash-chart-key"><i className="is-replies" />{replyLabel}{picked && <b>{num.format(picked.replies)}</b>}</span>
      </div>
      <div className="dash-chart-body">
        <div className="dash-chart-ticks" aria-hidden>{[max, max / 2, 0].map(n => <span key={n}>{num.format(n)}</span>)}</div>
        <div className="dash-chart-main">
          <div className="dash-chart-weeks" style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }} onPointerLeave={() => setHovered(null)}>
            {weeks.map((w, i) => (
              <button type="button" className="dash-chart-week" key={w.start} aria-pressed={selected === i}
                aria-label={`${range(w)} · ${sentLabel}: ${num.format(w.sent)} · ${replyLabel}: ${num.format(w.replies)}`}
                data-active={active === i} onClick={() => setSelected(selected === i ? null : i)}
                onPointerEnter={e => { if (e.pointerType === "mouse") setHovered(i); }}
                onFocus={e => { if (e.currentTarget.matches(":focus-visible")) setFocused(i); }} onBlur={() => setFocused(null)}>
                <i className="is-sent" style={{ height: `${100 * w.sent / max}%` }} />
                <i className="is-replies" style={{ height: `${100 * w.replies / max}%` }} />
              </button>
            ))}
          </div>
          <div className="dash-chart-dates" aria-hidden style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
            {weeks.map((w, i) => <span key={w.start} className={i % 2 !== 0 && i < weeks.length - 1 ? "is-minor" : undefined}>{date(w.end)}</span>)}
          </div>
        </div>
      </div>
    </div>
  );
}
