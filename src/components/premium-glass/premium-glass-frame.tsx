import Link from "next/link";
import { LayoutGrid, SendHorizonal, Compass, FileText, CreditCard } from "lucide-react";
import { Logo } from "@/components/logo";
// The dashboard body is styled entirely by the app's central premium CSS, which
// only the app-shell imports. /premium is outside the shell, so load the same
// set here. glass-dashboard.css MUST come last so its `.premium-glass` token
// overrides win.
import "@/components/ui-premium/premium.css";
import "@/components/ui-premium/shell.css";
import "@/components/ui-premium/legacy.css";
// peak-kpi.css normally rides on the (app) route-group layout; /premium is
// outside that group, so the KPI tiles render unstyled unless we load it here.
import "@/components/ui-premium/peak-kpi.css";
import "@/app/(app)/dashboard/dashboard.css";
import "./glass-dashboard.css";

/**
 * Glass chrome for the premium dashboard: dark slate canvas + drifting green
 * glow + frosted sidebar with the real LavorAI logo. It wraps the *real*
 * <DashboardView> — the premium look is applied purely by re-skinning the
 * existing `--pm-*` tokens (see `.premium-glass` in glass-dashboard.css), so
 * the logo, KPIs, panels and data are exactly the live dashboard's.
 */
const NAV = [
  { href: "/premium", label: "Panoramica", icon: LayoutGrid, active: true },
  { href: "/applications", label: "Candidature", icon: SendHorizonal, active: false },
  { href: "/discover", label: "Opportunità", icon: Compass, active: false },
  { href: "/cv", label: "CV e lettere", icon: FileText, active: false },
  { href: "/settings", label: "Abbonamento", icon: CreditCard, active: false },
] as const;

export function PremiumGlassFrame({ planLabel, children }: { planLabel: string; children: React.ReactNode }) {
  return (
    <div className="glass-dash premium-glass pm-scope" data-accent="verde">
      <div className="ga-glow" aria-hidden>
        <span className="ga-glow-a" />
        <span className="ga-glow-b" />
      </div>

      <div className="ga-shell">
        <aside className="ga-sidebar">
          <div className="ga-brand">
            <Logo href="/dashboard" size="sm" />
          </div>

          <nav className="ga-nav" aria-label="Sezioni">
            {NAV.map(({ href, label, icon: Icon, active }) => (
              <Link
                key={href}
                href={href}
                className="ga-nav-item"
                data-active={active || undefined}
                aria-current={active ? "page" : undefined}
              >
                {active && <span className="ga-nav-active" />}
                <Icon size={17} strokeWidth={1.9} aria-hidden />
                <span>{label}</span>
              </Link>
            ))}
          </nav>

          <div className="ga-sidebar-foot">
            <span className="ga-plan-chip">{planLabel}</span>
          </div>
        </aside>

        <main className="ga-main ga-main-dash">{children}</main>
      </div>
    </div>
  );
}
