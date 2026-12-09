import type { Metadata } from "next";
import Link from "next/link";
import { getLocale } from "next-intl/server";
import {
  ArrowRight,
  Briefcase,
  CalendarCheck,
  Check,
  ChevronRight,
  CircleAlert,
  Clock,
  Compass,
  FileText,
  MessageSquare,
  Send,
  TrendingUp,
  Trophy,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { getAttentionQueue } from "@/lib/attention-repository";
import { AppTopbar } from "@/components/design/topbar";
import { WelcomeModal } from "@/components/welcome-modal";
import { DashboardLiveRefresh } from "@/components/dashboard-live-refresh";
import { PostLoginCheckout } from "@/components/post-login-checkout";
import { NewSearchButton } from "@/components/new-search-button";
import { getCurrentUser } from "@/lib/session";
import { getOnboardingState } from "@/lib/onboarding";
import { prisma } from "@/lib/db";
import { rowToProfile } from "@/lib/cv-profile-types";
import { STAGE_LABEL } from "@/lib/ui-application-status";
import {
  applicationStage,
  getApplicationStageCounts,
  getRecruiterReplies,
  getOffers,
  getInterviewInvites,
  getMatchingOpportunityCount,
  getDashboardTimeSeries,
} from "@/lib/dashboard-metrics-shared";
import { DashboardCvFit } from "@/components/dashboard-cv-fit";
import { DashboardCvPaper } from "@/components/dashboard-cv-paper";
import { TrendChart, TrendLegend } from "@/components/ui-premium/trend-chart";
import { PeakKpiCard, dailyPeakLabels, type PeakKpiAccent } from "@/components/ui-premium/peak-kpi";
import { Pill } from "@/components/ui-premium/pill";
import { Avatar } from "@/components/ui-premium/avatar";
import { EmptyState as Empty } from "@/components/ui-premium/empty-state";
import { StatusBar } from "@/components/ui-premium/status-bar";
import { STAGE_ORDER, STAGE_TONE } from "@/components/ui-premium/tone";
import "./dashboard.css";

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

// Short visible explanations for the dashboard; the detailed stage copy
// remains available in the rest of the app and as a hover description here.
const stageHint: Partial<Record<(typeof STAGE_ORDER)[number], [string, string]>> = {
  submitted: ["Risposta del provider email", "Email provider only"],
  email_delivered: ["Consegnate via email, non ATS", "Email delivered, not ATS proof"],
  sent: ["Ricevuta ATS o conferma", "ATS receipt or confirmation"],
  sent_no_bounce: ["Esito non confermato", "Not confirmed"],
  sent_unverified: ["Senza ricevuta verificabile", "No verifiable receipt"],
  outcome_unknown: ["Tentativo senza prova", "Attempt with no evidence"],
  unverified: ["Non conteggiate come inviate", "Not counted as sent"],
};

/**
 * Dashboard (redesign 2026-10).
 *
 * Answers "what's happening, what needs me, what's next" with evidence-backed
 * counts only: five KPIs and a multi-column layout with every section
 * visible directly on the dashboard.
 * No greeting, no globe, no fabricated numbers, no admin UI.
 */

export default async function DashboardPage() {
  const [locale, user] = await Promise.all([getLocale(), getCurrentUser()]);
  if (!user) return null;

  const en = locale === "en";
  const tr = (it: string, english: string) => (en ? english : it);
  const lang = en ? "en" : "it";

  const [
    stageData,
    replies,
    interviews,
    offers,
    opportunities,
    latestCv,
    cvProfileRow,
    onboarding,
    attention,
    recentInterviews,
    recentActivity,
    series,
  ] = await Promise.all([
    getApplicationStageCounts(user.id),
    getRecruiterReplies(user.id),
    getInterviewInvites(user.id),
    getOffers(user.id),
    getMatchingOpportunityCount(user.id),
    prisma.cVDocument.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      select: { originalFilename: true, createdAt: true },
    }),
    prisma.cVProfile.findUnique({ where: { userId: user.id } }),
    getOnboardingState(user.id),
    getAttentionQueue(user.id, locale).catch(() => null),
    prisma.application.findMany({
      where: { userId: user.id, OR: [{ userStatus: "colloquio" }, { lastReplyKind: "colloquio" }] },
      orderBy: { lastReplyAt: "desc" },
      take: 3,
      select: { id: true, lastReplyAt: true, job: { select: { title: true, company: true } } },
    }),
    prisma.application.findMany({
      where: { userId: user.id, status: { not: "diagnostic" } },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: {
        id: true,
        createdAt: true,
        status: true,
        submittedVia: true,
        submitConfirmation: true,
        submissionReceiptJson: true,
        emailAttempts: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { status: true, providerEmailId: true, acceptedAt: true },
        },
        job: { select: { title: true, company: true } },
      },
    }),
    getDashboardTimeSeries(user.id).catch(() => null),
  ]);

  // ── Progress by journey stage ────────────────────────────────────────
  // Evidence-aware stages: "sent" is confirmed-with-proof only.
  // Legacy success+submittedAt rows are "sent_unverified", not "Esito da verificare".
  const { total: totalApplications, stages: stageCounts } = stageData;
  const confirmed = stageCounts.sent;
  const sentUnverified = stageCounts.sent_unverified;
  const stages = STAGE_ORDER.map((stage) => ({ stage, count: stageCounts[stage] })).filter((s) => s.count > 0);
  const classifiedTotal = stages.reduce((total, stage) => total + stage.count, 0);
  const trendHasData = !!series && series.weeks.some((w) => w.sent > 0 || w.replies > 0);

  const trendSeriesMeta = [
    { key: "sent" as const, label: tr("Invii confermati", "Confirmed sends"), tone: "green" as const },
    { key: "replies" as const, label: tr("Risposte", "Replies"), tone: "neutral" as const },
  ];

  const activity = recentActivity.map((app) => ({ ...app, stage: applicationStage(app) }));

  const cvProfile = cvProfileRow ? rowToProfile(cvProfileRow) : null;
  const hasCv = !!latestCv || !!cvProfile;
  const cvName = [cvProfile?.firstName, cvProfile?.lastName].filter(Boolean).join(" ") || user.name || "";

  const hasAccessCard = user.subscriptionStatus === "active" || user.subscriptionStatus === "trialing";
  const profileChecklist = [
    { label: tr("Email verificata", "Email verified"), done: !!user.emailVerified, href: "/settings" },
    { label: tr("CV caricato", "CV uploaded"), done: hasCv, href: "/cv" },
    { label: tr("Preferenze impostate", "Preferences set"), done: !!onboarding?.hasSetPreferences, href: "/preferences" },
    { label: tr("Metodo di pagamento", "Payment method"), done: hasAccessCard, href: "/settings" },
  ];
  const profileDone = profileChecklist.filter((i) => i.done).length;

  // ── To-do: real attention items, else the next onboarding step ───────
  const items = attention?.items ?? [];
  const rest = items.slice(1, 5);
  const fallbackNext = !onboarding?.hasVerifiedEmail
    ? { href: "/verify-email", title: tr("Verifica la tua email", "Verify your email"), detail: tr("Serve per inviare candidature a tuo nome.", "Needed to send applications on your behalf.") }
    : !onboarding?.hasUploadedCv
      ? { href: "/cv", title: tr("Carica il tuo CV", "Upload your CV"), detail: tr("È la base di ogni candidatura su misura.", "It is the base of every tailored application.") }
      : !onboarding?.hasSetPreferences
        ? { href: "/preferences", title: tr("Imposta le preferenze", "Set your preferences"), detail: tr("Ruoli, città e tipo di contratto.", "Roles, cities and contract type.") }
        : { href: "/discover", title: tr("Scegli il prossimo ruolo", "Choose your next role"), detail: tr("Esplora le offerte aperte.", "Explore open roles.") };
  const next = items[0] ?? fallbackNext;

  const kpis: { key: string; label: string; value: number; hint: string; href: string; icon: LucideIcon; daily: number[] | null; accent: PeakKpiAccent }[] = [
    { key: "confirmed", label: tr("Invii confermati", "Confirmed sends"), value: confirmed, hint: tr("con prova di consegna", "with delivery evidence"), href: "/applications?filter=sent", icon: Send, accent: "mint", daily: series?.daily.confirmed ?? null },
    { key: "sent_unverified", label: tr("Invii senza conferma", "Unconfirmed sends"), value: sentUnverified, hint: tr("registrati, senza ricevuta verificabile", "recorded, without a verifiable receipt"), href: "/applications?filter=sent_unverified", icon: CircleAlert, accent: "amber", daily: null },
    { key: "replies", label: tr("Risposte recruiter", "Recruiter replies"), value: replies, hint: tr("candidature con risposta", "applications with a reply"), href: "/inbox", icon: MessageSquare, accent: "blue", daily: series?.daily.replies ?? null },
    { key: "interviews", label: tr("Colloqui", "Interviews"), value: interviews, hint: tr("inviti ricevuti", "invites received"), href: "/interview", icon: CalendarCheck, accent: "cyan", daily: series?.daily.interviews ?? null },
    { key: "offers", label: tr("Offerte", "Offers"), value: offers, hint: tr("segnate da te", "marked by you"), href: "/applications?filter=offerta", icon: Trophy, accent: "violet", daily: null },
  ];

  return (
    <>
      <WelcomeModal show={false} />
      <DashboardLiveRefresh />
      <PostLoginCheckout />

      <AppTopbar title="Dashboard" actions={<NewSearchButton locale={locale} />} />

      <div className="dash">
        <section className="dash-kpis" aria-label={tr("Indicatori principali", "Key metrics")}>
          {kpis.map(({ key, icon: Icon, daily, ...metric }) => {
            const { chartLabel } = dailyPeakLabels(daily, metric.label, locale);
            const known = !!daily && daily.length > 1 && daily.every((n) => Number.isFinite(n) && n >= 0);
            const hasEvents = known && daily.some((n) => n > 0);
            const badge = hasEvents ? tr("30 giorni", "30 days")
              : known ? tr("30g · 0 eventi", "30d · 0 events") : tr("Totale", "All time");
            return (
              <PeakKpiCard key={key} id={key} {...metric} icon={<Icon size={16} strokeWidth={1.7} aria-hidden />}
                series={hasEvents ? daily : null} locale={locale} chartLabel={chartLabel} badge={badge} />
            );
          })}
        </section>

        <div className="pm-card dash-command">
          <section className="dash-command-next" aria-labelledby="dash-next-title">
            <span className="dash-command-icon" aria-hidden><ArrowRight size={19} strokeWidth={1.8} /></span>
            <div className="dash-command-copy">
              <span className="pm-eyebrow">{tr("Prossimo passo", "Next step")}</span>
              <h2 id="dash-next-title">{attention === null ? tr("Attività non disponibili", "Activity unavailable") : next.title}</h2>
              <p>{attention === null ? tr("Ricarica la pagina per riprovare.", "Reload the page to try again.") : next.detail}</p>
            </div>
            <Link href={attention === null ? "/dashboard" : next.href} className="pm-btn-primary">
              {attention === null ? tr("Riprova", "Retry") : tr("Apri", "Open")} <ArrowRight size={14} strokeWidth={1.8} aria-hidden />
            </Link>
          </section>
          <section className="dash-command-jobs" aria-labelledby="dash-discover-title">
            <span className="dash-command-icon" aria-hidden><Compass size={19} strokeWidth={1.8} /></span>
            <div className="dash-command-copy">
              <span className="pm-eyebrow">{tr("Ultimi 14 giorni", "Last 14 days")}</span>
              <h2 id="dash-discover-title"><strong>{opportunities.toLocaleString(en ? "en-GB" : "it-IT")}</strong> {tr("offerte compatibili", "matching roles")}</h2>
            </div>
            <Link href="/discover" className="pm-btn-ghost">{tr("Esplora", "Browse")} <ChevronRight size={14} strokeWidth={1.8} aria-hidden /></Link>
          </section>
        </div>

        <div className="dash-grid">
          <div className="dash-column dash-actions">
            {/* Progress */}
            <section aria-labelledby="dash-progress-title" className="pm-card dash-panel dash-panel-blue dash-progress">
              <header className="pm-card-head">
                <h2 id="dash-progress-title"><Briefcase size={15} strokeWidth={1.75} aria-hidden /> {tr("Stato candidature", "Application status")}</h2>
                <Link href="/applications" className="pm-link">{tr("Vedi tutte", "View all")} <ChevronRight size={14} strokeWidth={1.75} aria-hidden /></Link>
              </header>
              {stages.length > 0 ? (
                <>
                  <StatusBar showLegend={false} segments={stages.map(({ stage, count }) => ({ key: stage, label: STAGE_LABEL[stage][lang], count, tone: STAGE_TONE[stage] }))} />
                  <div className="dash-stages">
                    {stages.map(({ stage, count }) => (
                      <Link key={stage} href="/applications" className={`dash-stage tone-${STAGE_TONE[stage]}`} data-stage={stage} data-count={count} title={STAGE_LABEL[stage].hint[lang]}>
                        <span className="dash-stage-label"><span className={`pm-dot tone-${STAGE_TONE[stage]}`} aria-hidden />{STAGE_LABEL[stage][lang]}</span>
                        <span className="dash-stage-count">{count} <small>{Math.round(count / classifiedTotal * 100)}%</small></span>
                        {stageHint[stage] && <span className="dash-stage-hint">{stageHint[stage]?.[en ? 1 : 0]}</span>}
                      </Link>
                    ))}
                  </div>
                  <p className="pm-muted pm-foot">
                    {totalApplications} {tr("candidature totali · ricevute ATS e consegne email distinte", "total applications · ATS receipts and email deliveries shown separately")}
                  </p>
                </>
              ) : (
                <Empty icon={Briefcase} title={tr("Nessuna candidatura", "No applications yet")} text={tr("Quando prepariamo o inviamo una candidatura, la vedi qui per stato.", "When we prepare or send an application, it shows up here by status.")} cta={{ href: "/discover", label: tr("Esplora offerte", "Browse jobs") }} />
              )}
            </section>

            {/* Remaining to-do items */}
            {rest.length > 0 && (
              <section className="pm-card dash-panel dash-panel-amber dash-todo" aria-labelledby="dash-todo-title">
                <header className="pm-card-head">
                  <h2 id="dash-todo-title"><CircleAlert size={15} strokeWidth={1.75} aria-hidden /> {tr("Richiede attenzione", "Needs attention")}</h2>
                  <Link href="/inbox" className="pm-link">{tr("Apri inbox", "Open inbox")} <ChevronRight size={14} strokeWidth={1.75} aria-hidden /></Link>
                </header>
                <ul className="pm-list">
                  {rest.map((item) => (
                    <li key={item.id}>
                      <Link href={item.href} className="pm-row">
                        <span className="pm-row-text">
                          <strong>{item.title}</strong>
                          <small title={item.detail}>{item.detail}</small>
                        </span>
                        {item.unread === true && <Pill tone="amber">{tr("Non letto", "Unread")}</Pill>}
                        <ChevronRight size={15} strokeWidth={1.75} aria-hidden className="pm-row-go" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}


          </div>

          <div className="dash-column dash-results">
            {/* Weekly trend */}
            <section aria-labelledby="dash-trend-title" className="pm-card dash-panel dash-panel-mint dash-trend dash-panel-featured">
              <header className="pm-card-head">
                <h2 id="dash-trend-title"><TrendingUp size={15} strokeWidth={1.75} aria-hidden /> {tr("Andamento settimanale", "Weekly trend")}</h2>
                {trendHasData && <TrendLegend series={trendSeriesMeta} />}
              </header>
              {series === null ? (
                <p className="pm-muted pm-pad">{tr("Andamento non disponibile. Ricarica la pagina per riprovare.", "Trend unavailable. Reload the page to try again.")}</p>
              ) : trendHasData ? (
                <div className="pm-pad">
                  <TrendChart
                    buckets={series.weeks}
                    series={trendSeriesMeta.map((m) => ({ ...m, values: series.weeks.map((w) => w[m.key]) }))}
                    locale={locale}
                    ariaLabel={tr("Invii confermati e risposte recruiter per settimana, ultime 8 settimane", "Confirmed sends and recruiter replies per week, last 8 weeks")}
                  />
                  <p className="pm-muted pm-trend-note">{tr("Ultime 8 settimane · invii con prova e risposte dei recruiter", "Last 8 weeks · sends with evidence and recruiter replies")}</p>
                </div>
              ) : (
                <Empty icon={TrendingUp} title={tr("Nessuno storico ancora", "No history yet")} text={tr("Quando arrivano invii confermati e risposte, qui vedi l’andamento delle ultime 8 settimane.", "Once confirmed sends and replies arrive, the last 8 weeks show up here.")} />
              )}
            </section>

            {/* Activity */}
            <section className="pm-card dash-panel dash-panel-violet dash-activity" aria-labelledby="dash-activity-title">
              <header className="pm-card-head">
                <h2 id="dash-activity-title"><Clock size={15} strokeWidth={1.75} aria-hidden /> {tr("Attività recente", "Recent activity")}</h2>
              </header>
              {activity.length > 0 ? (
                <ol className="pm-timeline">
                  {activity.map((app) => (
                    <li key={app.id}>
                      <Link href={`/applications/${app.id}`} className="pm-tl-row">
                        <span className={`pm-tl-dot tone-${app.stage ? STAGE_TONE[app.stage] : "neutral"}`} aria-hidden />
                        <Avatar name={app.job.company ?? ""} />
                        <span className="pm-row-text">
                          <strong>{app.job.company}</strong>
                          <small title={app.job.title}>{app.job.title}</small>
                        </span>
                        {app.stage && <Pill tone={STAGE_TONE[app.stage]}>{STAGE_LABEL[app.stage][lang]}</Pill>}
                        <time className="pm-time" dateTime={app.createdAt.toISOString()}>{formatRelativeTime(app.createdAt, locale)}</time>
                      </Link>
                    </li>
                  ))}
                </ol>
              ) : (
                <Empty icon={Clock} title={tr("Nessuna attività recente", "No recent activity")} text={tr("Qui compariranno le tue candidature più recenti.", "Your latest applications will appear here.")} />
              )}
            </section>
            {/* Interviews */}
            <section className="pm-card dash-panel dash-panel-violet dash-interviews" aria-labelledby="dash-interviews-title">
              <header className="pm-card-head">
                <h2 id="dash-interviews-title"><CalendarCheck size={15} strokeWidth={1.75} aria-hidden /> {tr("Colloqui", "Interviews")}</h2>
                {interviews > 0 && <Link href="/interview" className="pm-link">{tr("Vedi tutti", "View all")} <ChevronRight size={14} strokeWidth={1.75} aria-hidden /></Link>}
              </header>
              {recentInterviews.length > 0 ? (
                <ul className="pm-list">
                  {recentInterviews.map((iv) => (
                    <li key={iv.id}>
                      <Link href={`/applications/${iv.id}`} className="pm-row">
                        <Avatar name={iv.job.company ?? ""} />
                        <span className="pm-row-text">
                          <strong>{iv.job.company}</strong>
                          <small title={iv.job.title}>{iv.job.title}</small>
                        </span>
                        {iv.lastReplyAt && <time className="pm-time" dateTime={iv.lastReplyAt.toISOString()}>{formatRelativeTime(iv.lastReplyAt, locale)}</time>}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="pm-muted pm-pad">{tr("Nessun invito a colloquio per ora. Gli inviti dei recruiter compaiono qui.", "No interview invites yet. Recruiter invites show up here.")}</p>
              )}
            </section>
          </div>

          <aside className="dash-column dash-side" aria-label={tr("Profilo e documenti", "Profile and documents")}>
            {/* CV */}
            <section className="pm-card dash-panel dash-panel-cyan dash-cv-panel" aria-labelledby="dash-cv-title">
              <header className="pm-card-head">
                <h2 id="dash-cv-title"><FileText size={15} strokeWidth={1.75} aria-hidden /> {tr("Il tuo CV", "Your CV")}</h2>
                {hasCv && <Link href="/cv" className="pm-link">{tr("Modifica", "Edit")} <ChevronRight size={14} strokeWidth={1.75} aria-hidden /></Link>}
              </header>
              {hasCv ? (
                <div className="pm-pad">
                  {cvProfile ? (
                    <Link href="/cv" className="dash-cv-sheet" aria-label={tr("Apri e modifica il tuo CV", "Open and edit your CV")}>
                      <DashboardCvFit><DashboardCvPaper profile={cvProfile} name={cvName} lang={lang} /></DashboardCvFit>
                    </Link>
                  ) : (
                    <p className="pm-muted">{tr("Il file è caricato. Completa il profilo CV per vedere l’anteprima.", "Your file is uploaded. Complete your CV profile to see the preview.")}</p>
                  )}
                  {latestCv && (
                    <p className="pm-muted dash-cv-file">
                      {latestCv.originalFilename} · {tr("caricato il", "uploaded")}{" "}
                      {latestCv.createdAt.toLocaleDateString(en ? "en-GB" : "it-IT", { day: "numeric", month: "short", year: "numeric" })}
                    </p>
                  )}
                </div>
              ) : (
                <Empty icon={FileText} title={tr("Nessun CV caricato", "No CV uploaded")} text={tr("Carica il CV per iniziare a candidarti.", "Upload your CV to start applying.")} cta={{ href: "/cv", label: tr("Carica CV", "Upload CV") }} />
              )}
            </section>

            {/* Profile */}
            <section className="pm-card dash-panel dash-panel-mint" aria-labelledby="dash-profile-title">
              <header className="pm-card-head">
                <h2 id="dash-profile-title"><UserRound size={15} strokeWidth={1.75} aria-hidden /> {tr("Il tuo profilo", "Your profile")}</h2>
                <span className="pm-count">{profileDone}/{profileChecklist.length}</span>
              </header>
              <div className="dash-meter" aria-hidden><span style={{ width: `${(profileDone / profileChecklist.length) * 100}%` }} /></div>
              <ul className="dash-checklist">
                {profileChecklist.map((item) => (
                  <li key={item.label}>
                    <Link href={item.href} className={`dash-check${item.done ? " is-done" : ""}`}>
                      <span className="dash-check-box">{item.done && <Check size={12} strokeWidth={2.25} aria-hidden />}</span>
                      <span>{item.label}</span>
                      {!item.done && <ChevronRight size={14} strokeWidth={1.75} aria-hidden className="dash-check-go" />}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>


          </aside>
        </div>
      </div>
    </>
  );
}

function formatRelativeTime(date: Date | string, locale: string): string {
  const diff = Date.now() - new Date(date).getTime();
  const minutes = Math.max(0, Math.floor(diff / 60000));
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  const en = locale === "en";
  if (minutes < 60) return en ? `${minutes}m ago` : `${minutes} min fa`;
  if (hours < 24) return en ? `${hours}h ago` : `${hours} h fa`;
  if (days < 7) return en ? `${days}d ago` : `${days} g fa`;
  return new Date(date).toLocaleDateString(en ? "en-GB" : "it-IT", { month: "short", day: "numeric" });
}
