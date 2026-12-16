"use client";
import { useRef, useState, type FormEvent } from "react";
import useSWR from "swr";
import { ArrowLeft, Bug, Check, ChevronDown, ChevronRight, Inbox, MessageSquare } from "lucide-react";
import { REPORT_STATUSES, reportCopy, reportError, type ReportItem, type ReportStatus } from "@/lib/feedback";
import { fetchReports, ReportBody, ReportLoadError, ReportMeta, ReportPagination, type ReportList } from "./feedback-shared";
import "./feedback.css";
import "./admin-reports.css";

export function AdminReportsView({ locale }: { locale: string }) {
  const c = reportCopy(locale);
  const [page, setPage] = useState(1);
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const selectedTrigger = useRef<HTMLButtonElement | null>(null);
  const listSection = useRef<HTMLElement>(null);
  const list = useSWR<ReportList>(`/api/admin/reports?page=${page}&category=${category}&status=${status}`, fetchReports, { shouldRetryOnError: false });
  const detail = useSWR<{ report: ReportItem }>(selected ? `/api/admin/reports/${selected}` : null, fetchReports, { shouldRetryOnError: false });
  const en = locale === "en";
  const reports = list.data?.reports ?? [];
  function select(id: string, trigger: HTMLButtonElement) {
    selectedTrigger.current = trigger;
    setSelected(id);
    requestAnimationFrame(() => detailRef.current?.focus());
  }
  function closeDetail() {
    setSelected(null);
    requestAnimationFrame(() => {
      if (selectedTrigger.current?.isConnected) selectedTrigger.current.focus();
      else listSection.current?.focus();
    });
  }
  return <section className="feedback-admin admin-report-desk">
    <header className="admin-report-heading">
      <span className="admin-report-emblem"><Inbox size={22} strokeWidth={1.7} aria-hidden /></span>
      <div>
        <div className="admin-report-kicker">Admin <span aria-hidden>·</span> {c.title}</div>
        <h1>{c.adminTitle}</h1>
        <p>{c.adminIntro}</p>
      </div>
    </header>
    <div className={`admin-report-grid${selected ? " admin-report-grid--selected" : ""}`}>
      <section className="admin-report-surface admin-report-list" aria-labelledby="admin-report-list-title" tabIndex={-1} ref={listSection}>
        <header className="admin-report-toolbar">
          <div className="admin-report-toolbar-title"><h2 id="admin-report-list-title">{en ? "Inbox" : "In arrivo"}</h2><p>{en ? "Open a report to view details." : "Apri una segnalazione per vedere i dettagli."}</p></div>
          <div className="report-filters admin-report-filters">
            <label>{en ? "Type" : "Tipo"}<span className="admin-report-select-control"><select value={category} onChange={e => { setCategory(e.target.value); setPage(1); }}><option value="">{c.all}</option><option value="bug">{en ? "Bugs" : "Bug"}</option><option value="feedback">Feedback</option></select><ChevronDown size={14} aria-hidden /></span></label>
            <label>{c.status}<span className="admin-report-select-control"><select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="">{c.all}</option>{REPORT_STATUSES.map(value => <option key={value} value={value}>{c.statuses[value]}</option>)}</select><ChevronDown size={14} aria-hidden /></span></label>
          </div>
        </header>
        <div className="admin-report-items" aria-busy={list.isLoading}>
          {list.error ? <ReportLoadError error={list.error} locale={locale} retry={() => void list.mutate()} /> : list.isLoading ? <p className="report-empty" role="status">{c.loading}</p> : !reports.length ? <p className="report-empty">{c.none}</p> : (
            <ul>{reports.map(report => {
              const TypeIcon = report.category === "bug" ? Bug : MessageSquare;
              return <li key={report.id}><button type="button" className="admin-report-item" aria-pressed={selected === report.id} onClick={e => select(report.id, e.currentTarget)}>
                <span className={`admin-report-item-icon admin-report-item-icon--${report.category}`}><TypeIcon size={16} strokeWidth={1.75} aria-hidden /></span>
                <span className="admin-report-item-text"><strong>{report.subject}</strong><small>{report.user?.name ?? report.user?.email}</small></span>
                <span className="admin-report-item-meta">
                  <span className="admin-report-category">{report.category === "bug" ? "Bug" : "Feedback"}</span>
                  <span className={`admin-report-status admin-report-status--${report.status}`}>{c.statuses[report.status]}</span>
                  <time dateTime={report.createdAt}>{new Date(report.createdAt).toLocaleDateString(en ? "en-GB" : "it-IT", { timeZone: "UTC" })}</time>
                </span>
                <ChevronRight className="admin-report-chevron" size={16} strokeWidth={1.8} aria-hidden />
              </button></li>;
            })}</ul>
          )}
        </div>
        <ReportPagination page={page} hasMore={list.data?.hasMore ?? false} disabled={list.isLoading} onPage={setPage} locale={locale} />
      </section>
      {selected && <div className="admin-report-surface admin-report-detail" ref={detailRef} tabIndex={-1} role="region" aria-label={c.details}>
        <header className="admin-report-detail-header"><span>{c.details}</span><button type="button" onClick={closeDetail}><ArrowLeft size={15} strokeWidth={1.8} aria-hidden />{c.back}</button></header>
        {detail.error ? <ReportLoadError error={detail.error} locale={locale} retry={() => void detail.mutate()} /> : detail.isLoading ? <p className="report-empty" role="status">{c.loading}</p> : detail.data ? <AdminReportDetail key={selected} report={detail.data.report} locale={locale} onSaved={() => { void detail.mutate(); void list.mutate(); }} /> : null}
      </div>}
    </div>
  </section>;
}

function AdminReportDetail({ report, locale, onSaved }: { report: ReportItem; locale: string; onSaved: () => void }) {
  const c = reportCopy(locale);
  const [status, setStatus] = useState<ReportStatus>(report.status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError(""); setSaved(false);
    try {
      const response = await fetch(`/api/admin/reports/${report.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
      const body = await response.json();
      if (!response.ok) { setError(body.error ?? "unavailable"); return; }
      setSaved(true); onSaved();
    } catch { setError("unavailable"); } finally { setBusy(false); }
  }
  return <article>
    <ReportMeta report={report} locale={locale} /><h2>{report.subject}</h2>
    <dl className="admin-report-detail-meta">
      {report.user && <div><dt>{c.reporter}</dt><dd>{[report.user.name, report.user.email].filter(Boolean).join(" · ")}</dd></div>}
      <div><dt>{c.language}</dt><dd>{report.locale === "en" ? "English" : "Italiano"}</dd></div>
    </dl>
    <ReportBody report={report} locale={locale} admin onChanged={onSaved} />
    <form onSubmit={save} className="report-triage"><label className="report-field">{c.status}<select value={status} disabled={busy} onChange={e => setStatus(e.target.value as ReportStatus)}>{REPORT_STATUSES.map(value => <option key={value} value={value}>{c.statuses[value]}</option>)}</select></label><button className="report-primary" type="submit" disabled={busy}><Check size={16} strokeWidth={2} aria-hidden />{busy ? c.saving : c.save}</button></form>
    {error && <p role="alert" className="report-notice">{reportError(error, locale)}</p>}{saved && <p role="status" className="report-notice report-success">{c.saved}</p>}
    <p className="report-muted">{c.updated}: {new Date(report.updatedAt).toLocaleString(locale === "en" ? "en-GB" : "it-IT", { timeZone: "UTC" })} UTC</p>
  </article>;
}
