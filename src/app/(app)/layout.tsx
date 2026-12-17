import "@/components/ui-premium/peak-kpi.css";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/design/app-shell";
import { CommandPalette } from "@/components/design/command-palette";
import { ThemeScript } from "@/components/design/theme-script";
import { UserPopup } from "@/components/user-popup";
import { OnboardingBanner } from "@/components/onboarding-banner";
import { UpgradePrompt } from "@/components/upgrade-prompt";
import { TrialBanner } from "@/components/trial-banner";
import { trialState } from "@/lib/billing";
import { appActivationRedirect } from "@/lib/onboarding-access";
import { CoverageWarning } from "@/components/coverage-warning";
import { getCurrentUser } from "@/lib/session";
import { effectiveTier } from "@/lib/billing";
import { isAdmin } from "@/lib/admin";
import { AdminAssistant } from "@/components/admin-assistant";
import { Notice } from "@/components/ui-premium/notice";
import { ShieldCheck } from "lucide-react";
import { prisma } from "@/lib/db";
import { heldForConsentWhere } from "@/lib/consent-questions-nudge";

/**
 * App layout. Strippato delle 2 prisma.count() che giravano su OGNI
 * navigazione (bloccanti pre-paint, 200-500ms felt latency).
 * I conteggi sidebar ora fluiscono via client SWR a /api/sidebar-stats
 * dopo il primo paint — navigazione tra pagine è istantanea, badge si
 * popolano subito dopo.
 *
 * Resta solo getCurrentUser() (session lookup, già cached da NextAuth)
 * + effectiveTier() (pure function) prima del render.
 */
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();

  if (!user) {
    if (process.env.AUTH_SECRET) redirect("/login");
    return null;
  }

  // Value-first activation gate: unverified / trial-expired / unpaid /
  // un-onboarded users are guided to the correct next step before they can use
  // the app. Single source of truth in onboarding-access.ts; admins bypass.
  const activationRedirect = appActivationRedirect(user);
  if (activationRedirect) redirect(activationRedirect);

  const tier = effectiveTier(user);
  const trial = trialState(user);
  // One indexed count, only for users still without privacy consent.
  const heldForConsent = user.privacyConsentAt
    ? 0
    : await prisma.application.count({ where: { userId: user.id, ...heldForConsentWhere() } }).catch(() => 0);
  const en = user.locale === "en";

  return (
    <>
      <ThemeScript />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-[hsl(var(--foreground))] focus:px-3 focus:py-2 focus:text-[hsl(var(--background))]"
      >
        Vai al contenuto principale
      </a>
      <AppShell
        sidebarProps={{
          // Conteggi NON forniti dal server: la sidebar fetcha
          // /api/sidebar-stats via SWR dopo il primo paint.
          userName: user.name ?? user.email.split("@")[0],
          userPlan:
            tier === "pro_plus"
              ? "Piano Pro+"
              : trial.status === "active"
                ? `Prova Pro · ${trial.daysLeft} ${trial.daysLeft === 1 ? "giorno" : "giorni"}`
                : tier === "pro"
                  ? "Piano Pro"
                  : "Account in pausa",
          isAdmin: isAdmin(user.email),
        }}
      >
        <OnboardingBanner />
        {!user.privacyConsentAt && (
          <Notice
            id="privacy-consent"
            icon={ShieldCheck}
            tone="amber"
            title={heldForConsent > 0
              ? (en
                ? `${heldForConsent} ${heldForConsent === 1 ? "application is" : "applications are"} waiting for your privacy consent.`
                : `${heldForConsent} ${heldForConsent === 1 ? "candidatura è in attesa" : "candidature sono in attesa"} del tuo consenso privacy.`)
              : (en ? "Applications are waiting for your privacy consent." : "Le candidature sono in attesa del tuo consenso privacy.")}
            body={user.locale === "en"
              ? "Queued applications cannot be sent until you review the notice and consent. Nothing is emailed to you from this prompt."
              : "Le candidature in coda restano bloccate finché non leggi l’informativa e acconsenti. Questo avviso non invia email."}
            action={{ href: "/settings#privacy-consent", label: user.locale === "en" ? "Review consent" : "Rivedi il consenso" }}
          />
        )}
        {/* Coverage warning: mostra solo se verticale utente low-coverage
            + modalità auto. Previene case Giuseppe (pagante che aspetta
            magia auto-apply su verticale non coperto). Self-hide se
            dismissed dall'utente o se verticale coperto. */}
        <CoverageWarning />
        {/* Prompt persistente upgrade Pro (solo Free tier, self-hides
            per Pro/Pro+/admin). Adatta il tono in base all'uso mensile. */}
        <TrialBanner />
        <UpgradePrompt />
        {children}
      </AppShell>
      {/* Assistente AI admin: pannello globale, si apre dalla voce in sidebar */}
      {isAdmin(user.email) && <AdminAssistant />}
      <CommandPalette />
      <UserPopup />
    </>
  );
}
