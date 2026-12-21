import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/design/icon";

/**
 * "De-charge" primitives — turn walls of prose into scannable structure.
 * Token-driven (mo-glass `--acc-*` / `--ink-*`), theme-adaptive, server-safe
 * (no client hooks; Disclosure uses native <details>). Styles: primitives.css.
 */
export type Accent = "neutral" | "mint" | "violet" | "sky" | "peach" | "amber" | "rose";

/** Pill tag. The text carries the meaning; colour only reinforces it. */
export function Chip({ children, icon, tone = "neutral", title }: { children: ReactNode; icon?: IconName; tone?: Accent; title?: string }) {
  return (
    <span className={`ui-chip ui-acc-${tone}`} title={title}>
      {icon && <Icon name={icon} size={12} aria-hidden />}
      {children}
    </span>
  );
}

/** Wrap-flow group of chips. Pass `items` for the common `a · b · c` → chips case, or children. */
export function ChipGroup({ items, tone = "neutral", icon, children, ariaLabel }: { items?: string[]; tone?: Accent; icon?: IconName; children?: ReactNode; ariaLabel?: string }) {
  return (
    <div className="ui-chips" role="list" aria-label={ariaLabel}>
      {items?.map((it) => <Chip key={it} tone={tone} icon={icon}>{it}</Chip>)}
      {children}
    </div>
  );
}

/** Compact icon + one tight line; replaces caveat paragraphs. */
export function InfoNote({ children, icon = "circle", tone = "neutral" }: { children: ReactNode; icon?: IconName; tone?: Accent }) {
  return (
    <div className={`ui-note ui-acc-${tone}`}>
      <Icon name={icon} size={15} aria-hidden className="ui-note-icon" />
      <span>{children}</span>
    </div>
  );
}

/**
 * Icon-led list; replaces blockquote / bullet walls. Default marker is a neutral
 * square (these are items to read, not tasks done) — pass `icon` to override.
 */
export function Checklist({ items, icon, tone = "neutral" }: { items: ReactNode[]; icon?: IconName; tone?: Accent }) {
  if (!items.length) return null;
  return (
    <ul className={`ui-checklist ui-acc-${tone}`}>
      {items.map((it, i) => (
        <li key={i}>
          {icon ? <Icon name={icon} size={14} aria-hidden className="ui-check-icon" /> : <span className="ui-check-marker" aria-hidden />}
          <span>{it}</span>
        </li>
      ))}
    </ul>
  );
}

/** Score ring: the value is the hero; label/caption sit beside it. */
export function ScoreMeter({ value, label, caption, tone = "mint" }: { value: number; label?: string; caption?: ReactNode; tone?: Accent }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const r = 26;
  const c = 2 * Math.PI * r;
  const off = c * (1 - v / 100);
  return (
    <div className={`ui-meter ui-acc-${tone}`}>
      <svg className="ui-meter-ring" viewBox="0 0 64 64" width="60" height="60" role="img" aria-label={label ? `${label}: ${v}%` : `${v}%`}>
        <circle className="ui-meter-track" cx="32" cy="32" r={r} fill="none" strokeWidth="6" />
        <circle className="ui-meter-arc" cx="32" cy="32" r={r} fill="none" strokeWidth="6" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={off} transform="rotate(-90 32 32)" />
        <text className="ui-meter-value" x="32" y="33" textAnchor="middle" dominantBaseline="middle">{v}<tspan className="ui-meter-pct">%</tspan></text>
      </svg>
      {(label || caption) && <div className="ui-meter-text">{label && <strong>{label}</strong>}{caption && <small>{caption}</small>}</div>}
    </div>
  );
}

/** Panel header: accent icon chip + eyebrow + title (+ optional action). Replaces identical <h2>s. */
export function SectionHeader({ icon, eyebrow, title, action, id, tone = "neutral" }: { icon?: IconName; eyebrow?: string; title: ReactNode; action?: ReactNode; id?: string; tone?: Accent }) {
  return (
    <div className="ui-section-head">
      {icon && <span className={`ui-section-ico ui-acc-${tone}`}><Icon name={icon} size={16} aria-hidden /></span>}
      <div className="ui-section-headings">
        {eyebrow && <span className="ui-eyebrow">{eyebrow}</span>}
        <h2 id={id} className="ui-section-title">{title}</h2>
      </div>
      {action && <div className="ui-section-action">{action}</div>}
    </div>
  );
}

/** Collapsible secondary detail (native <details>). */
export function Disclosure({ summary, children, defaultOpen = false }: { summary: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details className="ui-disclosure" open={defaultOpen}>
      <summary>
        <span className="ui-disclosure-label">{summary}</span>
        <Icon name="chevron-down" size={15} aria-hidden className="ui-disclosure-caret" />
      </summary>
      <div className="ui-disclosure-body">{children}</div>
    </details>
  );
}
