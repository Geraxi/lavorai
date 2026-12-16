import { adminPeriod, loadAdminGrowthMetrics } from "@/lib/admin-growth-metrics";
import { DataNotice, GrowthHeader, UpgradeReady } from "../_growth-ui";
import { Kpi } from "../_ui";
import { CircleDollarSign, CreditCard, ReceiptText, TrendingUp } from "lucide-react";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Revenue", robots: { index: false } };

export default async function RevenuePage({ searchParams }: { searchParams?: Promise<{ range?: string; from?: string; to?: string }> }) {
  const query = (await searchParams) ?? {};
  const m = await loadAdminGrowthMetrics(adminPeriod(query));
  const activePro = m.activePaid.filter(u => u.tier === "pro").length;
  const activePlus = m.activePaid.filter(u => u.tier === "pro_plus").length;
  const checkout = new Set(m.events.filter(e => e.name === "checkout_started").map(e => e.userId || e.sessionId).filter(Boolean)).size;
  const purchases = new Set(m.events.filter(e => e.name === "purchase_completed").map(e => e.userId || e.sessionId).filter(Boolean)).size;
  return (
    <div className="adm-page">
      <GrowthHeader title="Revenue" sub="Abbonamenti, checkout e priorità di conversione." active="/admin/revenue" query={query} />
      <div className="adm-revenue-kpis">
        <Kpi label="MRR attuale" value={`€${m.mrr.toLocaleString("it-IT", { maximumFractionDigits: 2 })}`} sub="Solo subscription Stripe attive" tone="good" icon={<CircleDollarSign size={15} />} />
        <Kpi label="Paganti attivi" value={m.activePaid.length} sub={`${activePro} Pro · ${activePlus} Pro+`} icon={<CreditCard size={15} />} />
        <Kpi label="Checkout avviati" value={checkout} sub={m.period.label} icon={<ReceiptText size={15} />} />
        <Kpi label="Pagamenti riusciti" value={purchases} sub="Eventi payment success nel periodo" icon={<TrendingUp size={15} />} />
      </div>
      <div className="adm-revenue-workspace">
        <div className="adm-revenue-funnel">
          <section className="adm-card" aria-labelledby="adm-revenue-funnel-title">
            <div className="adm-card-head"><div>
              <h2 className="adm-card-title" id="adm-revenue-funnel-title">Funnel abbonamento</h2>
              <p className="adm-card-sub">Checkout e pagamenti sono eventi del periodo; gli abbonamenti attivi sono il totale attuale.</p>
            </div></div>
            <dl className="adm-revenue-steps">
              <div><dt>Checkout avviato</dt><dd className="adm-num">{checkout}</dd></div>
              <div><dt>Pagamento riuscito</dt><dd className="adm-num">{purchases}</dd></div>
              <div><dt>Abbonamenti attivi ora</dt><dd className="adm-num">{m.activePaid.length}</dd></div>
            </dl>
          </section>
          <DataNotice>ARPU, churn, MRR history, cohort retention, upgrade/downgrade e payment failed richiedono eventi di fatturazione versionati. Sono intenzionalmente indicati come in raccolta, non dedotti dal piano attuale.</DataNotice>
        </div>
        <UpgradeReady metrics={m} />
      </div>
    </div>
  );
}
