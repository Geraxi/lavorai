import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLocale } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { effectiveTier, trialState } from "@/lib/billing";
import { PremiumGlassFrame } from "@/components/premium-glass/premium-glass-frame";
import { DashboardView } from "@/components/dashboard/dashboard-view";

export const metadata: Metadata = { title: "Premium · LavorAI" };
export const dynamic = "force-dynamic";

/**
 * Premium glass dashboard preview. Renders the *real* <DashboardView> (same
 * logo, KPIs, panels and data as /dashboard) inside the glass frame, which
 * re-skins it via `--pm-*` token overrides. No data or layout divergence.
 */
export default async function PremiumDashboardPage() {
  const [locale, user] = await Promise.all([getLocale(), getCurrentUser()]);
  if (!user) {
    if (process.env.AUTH_SECRET) redirect("/login");
    return null;
  }

  const tier = effectiveTier(user);
  const trial = trialState(user);
  const planLabel =
    tier === "pro_plus" ? "Piano Pro+"
      : trial.status === "active" ? `Prova Pro · ${trial.daysLeft} ${trial.daysLeft === 1 ? "giorno" : "giorni"}`
      : tier === "pro" ? "Piano Pro"
      : "Account in pausa";

  return (
    <PremiumGlassFrame planLabel={planLabel}>
      <DashboardView user={user} locale={locale} />
    </PremiumGlassFrame>
  );
}
