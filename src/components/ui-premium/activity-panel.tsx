"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AtSign, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, MessageCircle } from "lucide-react";
import { CompanyLogo } from "@/components/design/company-logo";

export type ActivityKind = "reply" | "needs_action" | "delivered";

export type ActivityFeedItem = {
  id: string;
  href: string;
  kind: ActivityKind;
  /** Company / known actor only — null when unknown (never invent names). */
  actor: string | null;
  /** Job/company URL for the real-logo lookup; null → logo falls back to the name guess, then initials. */
  url?: string | null;
  /** Role / job title when known. */
  role: string | null;
  /** Short status phrase shown under the identity line. */
  action: string;
  timeLabel: string | null;
  unread: boolean;
};

type TabId = "all" | ActivityKind;
const ITEMS_PER_PAGE = 4;

const KIND_ICON = {
  reply: MessageCircle,
  needs_action: CircleAlert,
  delivered: CheckCircle2,
} as const;

export function ActivityPanel({
  items,
  labels,
}: {
  items: ActivityFeedItem[];
  labels: {
    title: string;
    newBadgeTemplate: string;
    tabs: Record<TabId, string>;
    empty: string;
    unread: string;
    pagination: {
      label: string;
      previous: string;
      next: string;
      pageTemplate: string;
    };
  };
}) {
  const [{ tab, page }, setView] = useState<{ tab: TabId; page: number }>({ tab: "all", page: 0 });
  const selectTab = (next: TabId) => setView({ tab: next, page: 0 });
  const unreadCount = useMemo(() => items.filter((item) => item.unread).length, [items]);
  const visible = useMemo(
    () => (tab === "all" ? items : items.filter((item) => item.kind === tab)),
    [items, tab],
  );
  const lastPage = Math.max(0, Math.ceil(visible.length / ITEMS_PER_PAGE) - 1);
  const currentPage = Math.min(page, lastPage);
  const pageItems = visible.slice(currentPage * ITEMS_PER_PAGE, (currentPage + 1) * ITEMS_PER_PAGE);
  const panelId = `pm-activity-panel-${tab}`;
  const tabs: TabId[] = ["all", "reply", "needs_action", "delivered"];

  return (
    <section className="pm-activity" aria-labelledby="pm-activity-title">
      <header className="pm-activity-head">
        <h2 id="pm-activity-title">{labels.title}</h2>
        {unreadCount > 0 ? (
          <span className="pm-activity-badge">{labels.newBadgeTemplate.replace("{count}", String(unreadCount))}</span>
        ) : null}
      </header>

      <div className="pm-activity-tabs" role="tablist" aria-label={labels.title}>
        {tabs.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`pm-activity-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`pm-activity-panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            className={tab === id ? "is-active" : undefined}
            onClick={() => selectTab(id)}
            onKeyDown={(event) => {
              const index = tabs.indexOf(id);
              const next =
                event.key === "ArrowRight" ? tabs[(index + 1) % tabs.length]
                : event.key === "ArrowLeft" ? tabs[(index + tabs.length - 1) % tabs.length]
                : event.key === "Home" ? tabs[0]
                : event.key === "End" ? tabs[tabs.length - 1]
                : null;
              if (!next) return;
              event.preventDefault();
              selectTab(next);
              document.getElementById(`pm-activity-tab-${next}`)?.focus();
            }}
          >
            {labels.tabs[id]}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={panelId}
        aria-labelledby={`pm-activity-tab-${tab}`}
        className="pm-activity-body"
      >
        {visible.length === 0 ? (
          <p className="pm-muted pm-pad">{labels.empty}</p>
        ) : (
          <ul className="pm-activity-list">
            {pageItems.map((item) => {
              const Icon = KIND_ICON[item.kind] ?? AtSign;
              const hasActor = Boolean(item.actor?.trim());
              const hasRole = Boolean(item.role?.trim());
              return (
                <li key={`${item.kind}:${item.id}`}>
                  <Link href={item.href} className="pm-activity-row">
                    <span className="pm-activity-avatar">
                      {hasActor ? (
                        <CompanyLogo company={item.actor!} url={item.url} size={36} rounded={999} />
                      ) : (
                        <span className="pm-activity-kind-only" aria-hidden>
                          <Icon size={16} strokeWidth={1.85} />
                        </span>
                      )}
                    </span>
                    <span className="pm-activity-copy">
                      <span className="pm-activity-text">
                        {hasActor ? <strong>{item.actor}</strong> : null}
                        {hasActor && hasRole ? <span className="pm-activity-sep" aria-hidden> · </span> : null}
                        {hasRole ? <span className="pm-activity-role">{item.role}</span> : null}
                        {!hasActor && !hasRole ? <strong>{item.action}</strong> : null}
                      </span>
                      {(hasActor || hasRole) ? (
                        <span className="pm-activity-status">
                          <Icon size={12} strokeWidth={1.9} aria-hidden />
                          <span className="pm-activity-action">{item.action}</span>
                        </span>
                      ) : null}
                      {item.timeLabel ? (
                        <time className="pm-activity-time">{item.timeLabel}</time>
                      ) : null}
                    </span>
                    {item.unread ? (
                      <span
                        className="pm-activity-dot"
                        role="img"
                        aria-label={labels.unread}
                      />
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {lastPage > 0 ? (
        <nav className="pm-activity-pagination" aria-label={labels.pagination.label}>
          <button
            type="button"
            aria-label={labels.pagination.previous}
            aria-controls={panelId}
            disabled={currentPage === 0}
            onClick={() => setView({ tab, page: currentPage - 1 })}
          >
            <ChevronLeft size={17} aria-hidden />
          </button>
          <span className="pm-activity-page-number" role="status">
            {labels.pagination.pageTemplate
              .replace("{page}", String(currentPage + 1))
              .replace("{pages}", String(lastPage + 1))}
          </span>
          <button
            type="button"
            aria-label={labels.pagination.next}
            aria-controls={panelId}
            disabled={currentPage === lastPage}
            onClick={() => setView({ tab, page: currentPage + 1 })}
          >
            <ChevronRight size={17} aria-hidden />
          </button>
        </nav>
      ) : null}
    </section>
  );
}
