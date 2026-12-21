import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLocale } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { effectiveTier, trialState } from "@/lib/billing";
import { isAdmin } from "@/lib/admin";
import { ProfileHub } from "@/components/home-v2/profile-hub";

export const metadata: Metadata = { title: "Profilo · LavorAI" };
export const dynamic = "force-dynamic";

export default async function ProfiloPage() {
  const [locale, user] = await Promise.all([getLocale(), getCurrentUser()]);
  if (!user) {
    if (process.env.AUTH_SECRET) redirect("/login");
    return null;
  }
  const en = locale === "en";
  const tier = effectiveTier(user);
  const trial = trialState(user);
  const plan =
    tier === "pro_plus"
      ? en
        ? "Pro+ plan"
        : "Piano Pro+"
      : trial.status === "active"
        ? en
          ? `Pro trial · ${trial.daysLeft} ${trial.daysLeft === 1 ? "day" : "days"}`
          : `Prova Pro · ${trial.daysLeft} ${trial.daysLeft === 1 ? "giorno" : "giorni"}`
        : tier === "pro"
          ? en
            ? "Pro plan"
            : "Piano Pro"
          : en
            ? "Account paused"
            : "Account in pausa";
  const name = user.name ?? user.email.split("@")[0];

  return <ProfileHub name={name} plan={plan} locale={locale} isAdmin={isAdmin(user.email)} />;
}
