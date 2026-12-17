"use client";

import { usePathname } from "next/navigation";
import { AppTopbar } from "@/components/design/topbar";
import { AdminBell } from "@/components/admin-bell";
import type { AdminAlert } from "@/lib/admin-alerts";
const TITLES: Record<string, string> = {
  "/admin": "Panoramica",
  "/admin/reports": "Segnalazioni utenti",
  "/admin/growth": "Growth",
  "/admin/revenue": "Revenue",
  "/admin/outcomes": "Outcomes",
  "/admin/product": "Product",
  "/admin/traffic": "Traffico",
  "/admin/delivery": "Consegna",
  "/admin/reliability": "Affidabilità",
  "/admin/users": "Utenti",
  "/admin/jobs": "Job pool",
  "/admin/automation": "Automazione e utenti",
  "/admin/email-test": "Test email",
  "/admin/ats-test": "Test ATS",
  "/admin/db-health": "Stato database",
  "/admin/system": "Sistema",
  "/admin/customer-rollout": "Rilascio clienti",
  "/admin/ordinary-validation": "Verifica invio",
  "/admin/ordinary-validation/main": "Verifica invio in produzione",
};

/** Shared toolbar; admin-only controls stay on their original routes. */
export function AdminTopbar({ userName, email, alerts = [] }: { userName: string; email?: string; rangeLabel?: string; alerts?: AdminAlert[] }) {
  const pathname = usePathname() ?? "/admin";
  return (
    <AppTopbar title={TITLES[pathname] ?? "Area admin"} breadcrumb="Admin" actions={<>
      <AdminBell alerts={alerts} />
      <span className="adm-avatar" aria-label={userName} title={email || userName}>{getInitials(userName)}</span>
    </>} />
  );
}

function getInitials(name: string): string {
  const parts = name.split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) return "A";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
