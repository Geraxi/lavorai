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

const GENERIC_MESSAGE_TITLES = new Set([
  "Recruiter message",
  "Messaggio recruiter",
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
  job: { title: string; company: string | null; url?: string | null };
};

/**
 * Attention titles from the repository are either:
 * - applications: `"Role · Company"` (company may be blank)
 * - messages: company name, or a generic “Recruiter message” / “Messaggio recruiter”
 * Never invent a company; leave `actor` null when unknown so the UI can show a kind icon.
 * Never use long attention details as the row target — they produce awkward sentences.
 */
export function buildDashboardActivityFeed(input: {
  attention: { items: AttentionItem[] } | null;
  recent: RecentApp[];
  locale: "it" | "en";
}): ActivityFeedItem[] {
  const en = input.locale === "en";
  const items: ActivityFeedItem[] = [];

  for (const item of input.attention?.items ?? []) {
    const kind: ActivityKind =
      item.kind === "message" || item.kind === "draft" ? "reply" : "needs_action";
    const { company, role } = parseAttentionTitle(item);

    items.push({
      id: item.id,
      href: item.href,
      kind,
      actor: company,
      url: null, // attention items carry no company URL → name-guess, then initials
      role,
      action: activityStatus(kind, en),
      timeLabel: formatActivityTime(item.date, en),
      unread: item.unread === true || (item.unread == null && kind === "needs_action"),
    });
  }

  for (const app of input.recent) {
    const stage = applicationStage(app);
    if (!stage || !DELIVERED_STAGES.has(stage)) continue;
    const company = app.job.company?.trim() || null;
    const role = app.job.title?.trim() || null;
    items.push({
      id: `delivered:${app.id}`,
      href: `/applications/${app.id}`,
      kind: "delivered",
      actor: company,
      url: app.job.url ?? null, // real company/job URL → accurate logo lookup
      role,
      action: activityStatus("delivered", en),
      timeLabel: formatActivityTime((app.confirmedAt ?? app.submittedAt)?.toISOString() ?? null, en),
      unread: false,
    });
  }

  return items;
}

export function parseAttentionTitle(item: AttentionItem): { company: string | null; role: string | null } {
  const title = item.title?.trim() ?? "";
  if (!title) return { company: null, role: null };

  // Titles are `"Role · Company"`; company may be blank → `"Role ·"` after trim.
  if (item.kind === "application" || /\s+[·•](?:\s+|$)/.test(title)) {
    const [rolePart, ...companyParts] = title.split(/\s+[·•]\s*/);
    const role = rolePart?.trim() || null;
    const company = companyParts.join(" · ").trim() || null;
    return { company, role };
  }

  if (GENERIC_MESSAGE_TITLES.has(title)) return { company: null, role: null };
  return { company: title, role: null };
}

function activityStatus(kind: ActivityKind, en: boolean): string {
  if (kind === "reply") return en ? "Reply needed" : "Risposta richiesta";
  if (kind === "delivered") return en ? "Application delivered" : "Candidatura consegnata";
  return en ? "Action needed" : "Azione richiesta";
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
