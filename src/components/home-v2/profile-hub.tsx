"use client";

/**
 * Profile hub — the full-screen surface behind the top-right avatar. Holds
 * every secondary destination that is NOT one of the three bottom tabs, so the
 * tab bar stays clean and nothing from the old sidebar is lost. Rows link to
 * the existing routes for now; each target gets re-skinned into this world in a
 * later phase. Styling: home-v2 glass tokens only (home-v2.css).
 */

import Link from "next/link";
import { signOut } from "next-auth/react";
import useSWR from "swr";
import {
  FileText,
  Files,
  SlidersHorizontal,
  HelpCircle,
  Briefcase,
  Compass,
  BarChart3,
  Mic,
  Settings,
  MessageSquareText,
  Shield,
  Zap,
  LogOut,
  ChevronRight,
  type LucideIcon,
} from "lucide-react";

const fetcher = (u: string) => fetch(u).then((r) => r.json());

type Row = { href: string; label: string; Icon: LucideIcon };

export function ProfileHub({
  name,
  plan,
  locale,
  isAdmin,
}: {
  name: string;
  plan: string;
  locale: string;
  isAdmin: boolean;
}) {
  const en = locale === "en";
  const initial = (name.trim()[0] ?? "U").toUpperCase();

  const profile: Row[] = [
    { href: "/cv", label: en ? "Your CV" : "Il tuo CV", Icon: FileText },
    { href: "/materiali", label: en ? "CV by position" : "CV per posizione", Icon: Files },
    { href: "/preferences", label: en ? "Preferences" : "Preferenze", Icon: SlidersHorizontal },
    { href: "/questions", label: en ? "Questions" : "Domande", Icon: HelpCircle },
  ];
  const activity: Row[] = [
    { href: "/jobs", label: en ? "Job board" : "Offerte di lavoro", Icon: Briefcase },
    { href: "/discover", label: en ? "Discover" : "Scopri", Icon: Compass },
    { href: "/analytics", label: en ? "Analytics" : "Analisi", Icon: BarChart3 },
    { href: "/interview", label: en ? "Interviews" : "Colloqui", Icon: Mic },
  ];
  const account: Row[] = [
    { href: "/settings", label: en ? "Settings" : "Impostazioni", Icon: Settings },
    { href: "/feedback", label: en ? "Feedback & bugs" : "Feedback e bug", Icon: MessageSquareText },
    ...(isAdmin ? [{ href: "/admin", label: "Admin", Icon: Shield } as Row] : []),
  ];

  return (
    <div className="hv2-page">
      <div className="hv2-hub">
        <header className="hv2-hub-head">
          <span className="hv2-hub-avatar" aria-hidden="true">{initial}</span>
          <span className="hv2-hub-id">
            <strong>{name}</strong>
            <small>{plan}</small>
          </span>
        </header>

        <HubGroup label={en ? "Your profile" : "Il tuo profilo"} rows={profile} />

        <section className="hv2-hub-group">
          <h2 className="hv2-hub-group-label">{en ? "Automation" : "Automazione"}</h2>
          <div className="hv2-hub-card">
            <AutoApplyRow en={en} />
          </div>
        </section>

        <HubGroup label={en ? "Explore & activity" : "Esplora e attività"} rows={activity} />

        <HubGroup label={en ? "Account" : "Account"} rows={account}>
          <button
            type="button"
            className="hv2-hub-row danger"
            onClick={() => signOut({ callbackUrl: "/login" })}
          >
            <span className="hv2-hub-row-ico">
              <LogOut size={18} strokeWidth={1.9} aria-hidden="true" />
            </span>
            <span className="hv2-hub-row-label">{en ? "Log out" : "Esci"}</span>
          </button>
        </HubGroup>
      </div>
    </div>
  );
}

function HubGroup({
  label,
  rows,
  children,
}: {
  label: string;
  rows: Row[];
  children?: React.ReactNode;
}) {
  return (
    <section className="hv2-hub-group">
      <h2 className="hv2-hub-group-label">{label}</h2>
      <div className="hv2-hub-card">
        {rows.map(({ href, label: rowLabel, Icon }) => (
          <Link key={href} href={href} className="hv2-hub-row">
            <span className="hv2-hub-row-ico">
              <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
            </span>
            <span className="hv2-hub-row-label">{rowLabel}</span>
            <ChevronRight size={17} strokeWidth={2} className="hv2-hub-row-go" aria-hidden="true" />
          </Link>
        ))}
        {children}
      </div>
    </section>
  );
}

/** Auto-apply status row. Shows the current mode; the full control lives in
 *  Preferenze until the native home-v2 toggle is built (Home/Automation phase). */
function AutoApplyRow({ en }: { en: boolean }) {
  const { data } = useSWR<{ autoApplyMode?: "off" | "manual" | "hybrid" | "auto" }>(
    "/api/preferences",
    fetcher,
  );
  const mode = data?.autoApplyMode ?? "manual";
  const labels: Record<string, [string, string]> = {
    off: ["Disattivata", "Off"],
    manual: ["Manuale", "Manual"],
    hybrid: ["Ibrida", "Hybrid"],
    auto: ["Automatica", "Automatic"],
  };
  const [it, eng] = labels[mode] ?? labels.manual;
  const on = mode === "auto" || mode === "hybrid";
  return (
    <Link href="/preferences" className="hv2-hub-row">
      <span className="hv2-hub-row-ico">
        <Zap size={18} strokeWidth={1.9} aria-hidden="true" />
      </span>
      <span className="hv2-hub-row-label">{en ? "Auto-apply" : "Candidatura automatica"}</span>
      <span className={`hv2-hub-state${on ? " on" : ""}`}>{en ? eng : it}</span>
      <ChevronRight size={17} strokeWidth={2} className="hv2-hub-row-go" aria-hidden="true" />
    </Link>
  );
}
