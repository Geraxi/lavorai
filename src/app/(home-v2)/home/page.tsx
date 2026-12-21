import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { getDashboardGlobeData } from "@/lib/dashboard-globe-data";
import {
  getApplicationStageCounts,
  getRecruiterReplies,
  getInterviewInvites,
  getOffers,
  getActionsNeeded,
} from "@/lib/dashboard-metrics-shared";
import { GlobeHome } from "@/components/home-v2/globe-home";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Home · LavorAI" };

function buildSubtitle(counts: { open: number; sent: number; desired: number; saved: number }): string {
  const parts: string[] = [];
  if (counts.saved > 0) parts.push(`${counts.saved} ${counts.saved === 1 ? "candidatura in preparazione" : "candidature in preparazione"}`);
  if (counts.sent > 0) parts.push(`${counts.sent} ${counts.sent === 1 ? "inviata" : "inviate"}`);
  if (parts.length === 0 && counts.open > 0) parts.push(`${counts.open} ${counts.open === 1 ? "opportunità sulla mappa" : "opportunità sulla mappa"}`);
  return parts.join(" · ") || "Imposta ruoli e città per vedere le opportunità sulla mappa.";
}

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // All metrics are the shared, canonical definitions so Home matches the rest
  // of the app (Candidature, Inbox, Analisi). Owner-scoped by each function.
  const [{ markers, stats }, stageData, risposte, colloqui, offerte, actionsNeeded] = await Promise.all([
    getDashboardGlobeData(user.id),
    getApplicationStageCounts(user.id),
    getRecruiterReplies(user.id),
    getInterviewInvites(user.id),
    getOffers(user.id),
    getActionsNeeded(user.id),
  ]);

  const kpis = {
    candidature: stageData.total,
    inviate: stageData.stages.sent,
    risposte,
    colloqui,
    offerte,
    opportunita: stats.counts.open,
  };

  const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
  const nextAction =
    actionsNeeded > 0
      ? {
          title: `${actionsNeeded} ${plural(actionsNeeded, "candidatura da completare", "candidature da completare")}`,
          sub: "Approva o completa i dettagli per inviarle.",
          cta: "Completa",
          href: "/home/candidature",
        }
      : risposte > 0
        ? {
            title: `${risposte} ${plural(risposte, "risposta dai recruiter", "risposte dai recruiter")}`,
            sub: "Rispondi per far avanzare la conversazione.",
            cta: "Apri messaggi",
            href: "/home/messaggi",
          }
        : stats.counts.open > 0
          ? {
              title: "Opportunità sulla mappa",
              sub: `${stats.counts.open} ${plural(stats.counts.open, "offerta compatibile ti aspetta", "offerte compatibili ti aspettano")}.`,
              cta: "Esplora",
              href: "/jobs",
            }
          : {
              title: "Completa il tuo profilo",
              sub: "Imposta ruoli e città per ricevere offerte su misura.",
              cta: "Preferenze",
              href: "/preferences",
            };

  return (
    <GlobeHome
      markers={markers}
      subtitle={buildSubtitle(stats.counts)}
      kpis={kpis}
      nextAction={nextAction}
    />
  );
}
