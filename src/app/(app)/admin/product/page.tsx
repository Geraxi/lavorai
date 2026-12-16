import { loadActivationEvidence } from "@/lib/activation-evidence";
import { ActivationEvidence } from "@/components/activation-evidence";
import { adminPeriod, loadAdminGrowthMetrics } from "@/lib/admin-growth-metrics";
import { GrowthHeader } from "../_growth-ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { isAdmin } from "@/lib/admin";
import { loadAdminPreferenceReport } from "@/lib/admin-preference-report";
import { AdminPreferenceKpis } from "./_preference-kpis";
import "./product.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Product", robots: { index: false } };
export default async function ProductPage({ searchParams }: { searchParams?: Promise<{ range?: string; from?: string; to?: string; includeTest?: string; rolesPage?: string; areasPage?: string }> }) {
 const viewer = await getCurrentUser();
 if (!isAdmin(viewer?.email)) notFound();
 const query = (await searchParams) ?? {};
 const includeTest = query.includeTest === "1";
 const [m, preferences, activation] = await Promise.all([loadAdminGrowthMetrics(adminPeriod(query)), loadAdminPreferenceReport(includeTest), loadActivationEvidence(viewer?.email, adminPeriod(query)).catch(() => null)]);
 const preferenceQuery = new URLSearchParams();
 for (const [key, value] of Object.entries(query)) if (value !== undefined) preferenceQuery.set(key, value);
 if (includeTest) preferenceQuery.delete("includeTest"); else preferenceQuery.set("includeTest", "1");
 preferenceQuery.delete("rolesPage");
 preferenceQuery.delete("areasPage");
 const preferenceToggleHref = `/admin/product?${preferenceQuery.toString()}#preferenze`;
 return (
  <div className="adm-page product-page">
    <GrowthHeader title="Product" query={query} />
    <div className="product-overview">
      <div className="product-activation"><ActivationEvidence metrics={activation} compact /></div>
      <section className="adm-card product-status" aria-labelledby="adm-product-status">
        <div className="product-section-heading">
          <span className="product-eyebrow">Nel periodo</span>
          <h2 className="adm-card-title" id="adm-product-status">Stati delle candidature</h2>
        </div>
        {m.appByStatus.length ? <dl className="product-status-list">{m.appByStatus.map(([status, n]) => (
          <div key={status}><dt>{status}</dt><dd className="adm-num">{n.toLocaleString("it-IT")}</dd></div>
        ))}</dl> : <p className="adm-card-sub">Nessuna candidatura creata nel periodo.</p>}
        <p className="product-note">Tailoring per candidatura, ritorni, visualizzazioni e ricerche non ancora misurati qui.</p>
      </section>
    </div>
    <AdminPreferenceKpis metrics={preferences} includeTest={includeTest} query={query}
      actions={<Link href={preferenceToggleHref} className="adm-btn">{includeTest ? "Preferenze: solo reali" : "Preferenze: includi test"}</Link>} />
  </div>
 );
}
