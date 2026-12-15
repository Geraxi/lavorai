import type { AttentionItem } from "@/lib/attention";
import type { ActivityFeedItem, ActivityKind } from "@/components/ui-premium/activity-panel";
import { applicationStage } from "@/lib/dashboard-metrics-shared";
import type { JourneyStage } from "@/lib/ui-application-status";

const DELIVERED_STAGES = new Set<JourneyStage>([
  "sent",
  "email_delivered",
  "sent_no_bounce",
  "submitted",
]);

type RecentApp = {
  id: string;
  status: string;
  submittedVia: string | null;
  submitConfirmation: string | null;
  submissionReceiptJson: string | null;
  confirmedAt: Date | null;
  submittedAt: Date | null;
  emailAttempts: Array<{ status: string; providerEmailId: string | null; acceptedAt: Date | null }>;
  job: { title: string; company: string | null };
};

export function buildDashboardActivityFeed(input: {
  attention: { items: AttentionItem[] } | null;
  recent: RecentApp[];
  locale: "it" | "en";
}): ActivityFeedItem[] {
  const en = input.locale === "en";
  const items: ActivityFeedItem[] = [];

  for (const item of input.attention?.items ?? []) {
    const kind: ActivityKind = item.kind === "message" || item.kind === "draft" ? "reply" : "needs_action";
    const company = item.title.includes(" · ") ? item.title.split(" · ").slice(1).join(" · ").trim() : item.title;
    const role = item.title.includes(" · ") ? item.title.split(" · ")[0]!.trim() : item.detail;
    items.push({
      id: item.id,
      href: item.href,
      kind,
      actor: company || (en ? "LavorAI" : "LavorAI"),
      action:
        kind === "reply"
          ? (en ? "needs a reply on" : "richiede una risposta su")
          : (en ? "needs action for" : "richiede un’azione su"),
      target: role || item.detail,
      timeLabel: formatActivityTime(item.date, en),
      unread: item.unread === true || item.unread == null && kind === "needs_action",
    });
  }

  for (const app of input.recent) {
    const stage = applicationStage(app);
    if (!stage || !DELIVERED_STAGES.has(stage)) continue;
    items.push({
      id: `delivered:${app.id}`,
      href: `/applications/${app.id}`,
      kind: "delivered",
      actor: app.job.company?.trim() || (en ? "Company" : "Azienda"),
      action: en ? "application delivered for" : "candidatura consegnata per",
      target: app.job.title,
      timeLabel: formatActivityTime((app.confirmedAt ?? app.submittedAt)?.toISOString() ?? null, en),
      unread: false,
    });
  }

  return items;
}

function formatActivityTime(iso: string | null, en: boolean): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString(en ? "en-GB" : "it-IT", { hour: "2-digit", minute: "2-digit" });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const wasYesterday =
    date.getFullYear() === yesterday.getFullYear()
    && date.getMonth() === yesterday.getMonth()
    && date.getDate() === yesterday.getDate();
  if (wasYesterday) return en ? "Yesterday" : "Ieri";
  return date.toLocaleDateString(en ? "en-GB" : "it-IT", { day: "numeric", month: "short" });
}
