import { adminPeriod, loadAdminGrowthMetrics } from "@/lib/admin-growth-metrics";
import { DataNotice, GrowthHeader } from "../_growth-ui";
import { Kpi } from "../_ui";
import { BadgeCheck, BriefcaseBusiness, MessageSquareReply, Trophy } from "lucide-react";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Outcomes", robots: { index: false } };

export default async function OutcomesPage({ searchParams }: { searchParams?: Promise<{ range?: string; from?: string; to?: string }> }) {
  const q = (await searchParams) ?? {};
  const m = await loadAdminGrowthMetrics(adminPeriod(q));
  const sent = m.delivered;
  const confirmed = m.confirmed;
  return (
    <div className="adm-page">
      <GrowthHeader title="Outcomes" sub="Dalla candidatura consegnata ai risultati che contano." active="/admin/outcomes" query={q} />
      <div className="adm-revenue-kpis">
        <Kpi label="Candidature consegnate" value={sent} sub={m.period.label} icon={<BriefcaseBusiness size={15} />} />
        <Kpi label="Confermate sul portale" value={confirmed} sub="Con ricevuta del portale" tone="good" icon={<BadgeCheck size={15} />} />
        <Kpi label="Risposte recruiter" value="In raccolta" sub="Nuovo evento outcome" icon={<MessageSquareReply size={15} />} />
        <Kpi label="Colloqui / offerte" value="In raccolta" sub="Nuovo evento outcome" icon={<Trophy size={15} />} />
      </div>
      <section className="adm-card" aria-labelledby="outcomes-delivery-title">
        <div className="adm-card-head"><div>
          <h2 className="adm-card-title" id="outcomes-delivery-title">Qualità della consegna</h2>
          <p className="adm-card-sub">Un tentativo di invio senza prova non entra nei totali.</p>
        </div></div>
        <dl className="adm-revenue-steps adm-outcomes-steps">
          <div><dt>Con evidenza di consegna</dt><dd className="adm-num">{sent}</dd></div>
          <div><dt>Di cui con conferma sul portale</dt><dd className="adm-num">{confirmed}</dd></div>
        </dl>
      </section>
      <DataNotice>Il collegamento a recruiter reply, colloqui e offerte sarà mostrato appena i rispettivi eventi sono registrati in modo strutturato. Nessun outcome viene stimato.</DataNotice>
    </div>
  );
}
