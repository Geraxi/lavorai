import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { isAdmin } from "@/lib/admin";
import { isApplicationAccessPaused, requiresPaymentMethodBeforeApp, stripeCheckoutTrialEnd, trialEnd, trialExtensionActive } from "@/lib/billing";
import { StartMembershipActions } from "./start-membership-actions";
import { SupportLink } from "@/components/support-link";
import { Logo } from "@/components/logo";
import { UserPopup } from "@/components/user-popup";

export const metadata = {
  title: "Attiva la prova Pro | LavorAI",
  robots: { index: false, follow: false },
};

export default async function StartMembershipPage({
  searchParams,
}: {
  searchParams: Promise<{ subscribed?: string; canceled?: string; feedback?: string }>;
}) {
  const params = await searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (isAdmin(user.email)) redirect("/dashboard");
  if (!user.emailVerified) redirect("/login?verify=required");
  if (isApplicationAccessPaused(user)) redirect("/trial-expired");
  if (!requiresPaymentMethodBeforeApp(user)) redirect(user.onboardedAt ? "/dashboard" : "/onboarding");

  const endsAt = trialEnd(user);
  const date = endsAt?.toLocaleDateString("it-IT", { day: "numeric", month: "long" }) ?? "tra 7 giorni";
  // Stripe needs >= 48h of trial: with less left the first charge moves later.
  const stripeTrial = endsAt ? stripeCheckoutTrialEnd(endsAt) : null;
  const firstChargeDate = stripeTrial?.clamped
    ? stripeTrial.trialEnd.toLocaleString("it-IT", { timeZone: "Europe/Rome", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <main className="min-h-screen overflow-hidden bg-[#0a0b0b] px-5 py-7 text-white sm:px-8 sm:py-10">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_75%_30%,rgba(16,185,129,.18),transparent_28%),radial-gradient(circle_at_20%_90%,rgba(14,116,144,.16),transparent_26%)]" />
      <section className="relative mx-auto grid min-h-[calc(100dvh-5rem)] max-w-6xl items-center gap-10 lg:grid-cols-[1.05fr_.95fr]">
        <div className="max-w-xl">
          <Logo />
          <p className="mt-16 text-xs font-bold uppercase tracking-[.22em] text-emerald-300">Prima di iniziare</p>
          <h1 className="mt-4 text-4xl font-semibold leading-[1.02] tracking-[-.045em] sm:text-6xl">
            Attiva la tua prova.<br />
            <span className="text-emerald-400">Nessun addebito oggi.</span>
          </h1>
          <p className="mt-6 max-w-lg text-base leading-7 text-slate-300 sm:text-lg">
            {trialExtensionActive(user)
              ? <>Aggiungi una carta per usare la settimana di prova extra. La settimana termina il {date}; nessun addebito fino ad allora, poi il piano si rinnova automaticamente salvo disdetta.</>
              : <>Aggiungi una carta per continuare con CV e preferenze. La prova termina il {date}, 7 giorni dopo la registrazione; il primo addebito avverrà alla fine della prova, salvo disdetta.</>}
            {firstChargeDate && <span className="mt-3 block text-sm text-emerald-200">Ti restano meno di 48 ore di prova. Stripe richiede almeno 48 ore prima del primo addebito, quindi se attivi ora il primo addebito avverrà più tardi, intorno al {firstChargeDate} (mai prima), salvo disdetta.</span>}
          </p>
          <div className="mt-10 grid max-w-md grid-cols-3 gap-0 border-y border-white/10 text-sm text-slate-300">
            <div className="py-4 pr-4"><span className="block font-mono text-xs text-emerald-300">01 · OGGI</span><span className="mt-1 block">Metodo sicuro</span></div>
            <div className="border-l border-white/10 py-4 pl-4"><span className="block font-mono text-xs text-emerald-300">02 · PROFILO</span><span className="mt-1 block">CV e preferenze</span></div>
            <div className="border-l border-white/10 py-4 pl-4"><span className="block font-mono text-xs text-emerald-300">03 · POI</span><span className="mt-1 block">€19,99/mese</span></div>
          </div>
        </div>
        <div className="rounded-[28px] border border-white/12 bg-slate-950/70 p-5 shadow-2xl shadow-emerald-950/40 backdrop-blur sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div><p className="text-sm font-medium text-emerald-300">Passaggio obbligatorio</p><h2 className="mt-1 text-2xl font-semibold tracking-tight">Aggiungi la tua carta</h2></div>
            <span className="rounded-full border border-emerald-300/20 bg-emerald-400/10 px-3 py-1 text-xs font-semibold text-emerald-200">Carta richiesta</span>
          </div>
          <SupportLink />
          <p className="mt-3 text-center text-sm text-slate-300">
            <Link href="/account-data" className="underline underline-offset-4">Esporta i dati o cancella l’account</Link>
          </p>
          <StartMembershipActions confirming={params.subscribed === "1" || user.subscriptionStatus === "pending_payment_method"} canceled={params.canceled === "1"} />
          <p className="mt-5 text-center text-xs leading-5 text-slate-400">Il pagamento viene gestito da Stripe. Apple Pay e Google Pay compaiono quando sono disponibili sul tuo dispositivo.</p>
        </div>
      </section>
      {params.feedback === "checkout" && <UserPopup />}
    </main>
  );
}
