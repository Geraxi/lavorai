import type { Metadata } from "next";
import { getDbDiagnostics } from "@/lib/db-diagnostics";
import { Kpi, PageTitle } from "../_ui";

export const metadata: Metadata = { title: "Admin · Database health", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Internal admin-only read-only view. The parent /admin layout enforces admin access. */
export default async function DbHealthPage() {
  const report = await getDbDiagnostics();
  return (
    <section className="adm-page adm-db-health">
      <PageTitle title="Stato del database" />
      <div className="adm-db-checks" role="group" aria-label="Controlli delle connessioni">
        {[report.database, report.direct].map(check => (
          <Kpi key={check.target.label} label={check.target.label}
            value={check.ok ? "Operativo" : check.target.sourcePresent ? "Errore" : "Non configurato"}
            sub={check.ok ? "Query di diagnostica riuscita" : check.target.sourcePresent ? "Query di diagnostica non riuscita" : "Endpoint non presente"}
            tone={check.ok ? "good" : check.target.sourcePresent ? "bad" : "warn"} />
        ))}
        <Kpi label="Confronto endpoint" value={report.sameDatabase ? "Coincidenti" : "Non confermati"}
          sub="Identità del database di destinazione" tone={report.sameDatabase ? "good" : "warn"} />
      </div>
    </section>
  );
}
