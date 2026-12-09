import type { Metadata } from "next";
import Link from "next/link";
import { getLocale } from "next-intl/server";
import { ArrowRight, Briefcase, CalendarCheck, ChevronRight, CircleAlert, FileText, MessageSquare, Send, TrendingUp, Trophy, type LucideIcon } from "lucide-react";
import { AppTopbar } from "@/components/design/topbar";
import { WelcomeModal } from "@/components/welcome-modal";
import { DashboardLiveRefresh } from "@/components/dashboard-live-refresh";
import { PostLoginCheckout } from "@/components/post-login-checkout";
import { NewSearchButton } from "@/components/new-search-button";
import { DashboardCvFit } from "@/components/dashboard-cv-fit";
import { DashboardCvPaper } from "@/components/dashboard-cv-paper";
import { TrendChart, TrendLegend } from "@/components/ui-premium/trend-chart";
import { PeakKpiCard, dailyPeakLabels, type PeakKpiAccent } from "@/components/ui-premium/peak-kpi";
import { Pill } from "@/components/ui-premium/pill";
import { STAGE_TONE } from "@/components/ui-premium/tone";
import { getAttentionQueue } from "@/lib/attention-repository";
import { getCurrentUser } from "@/lib/session";
import { getOnboardingState } from "@/lib/onboarding";
import { prisma } from "@/lib/db";
import { rowToProfile } from "@/lib/cv-profile-types";
import { STAGE_LABEL, type JourneyStage } from "@/lib/ui-application-status";
import { applicationStage, getApplicationStageCounts, getRecruiterReplies, getOffers, getInterviewInvites, getMatchingOpportunityCount, getDashboardTimeSeries } from "@/lib/dashboard-metrics-shared";
import "./dashboard.css";

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

// Keep state distinctions, without repeating the full tracking-page copy.
const shortStage = {
  awaiting_approval: ["Da approvare", "Review"],
  manual: ["Manuale", "Manual"],
  preparing: ["In preparazione", "Preparing"],
  prepared: ["Bozza pronta", "Draft ready"],
  approved: ["In coda", "Queued"],
  in_flight: ["In corso", "In progress"],
  submitted: ["Accettata dal provider", "Provider accepted"],
  email_delivered: ["Email consegnata", "Email delivered"],
  sent: ["Con prova ATS", "ATS receipt"],
  sent_no_bounce: ["Nessun rimbalzo", "No bounce"],
  sent_unverified: ["Senza ricevuta", "No receipt"],
  outcome_unknown: ["Esito sconosciuto", "Unknown outcome"],
  unverified: ["Da verificare", "Needs checking"],
  stopped: ["Non inviata", "Not sent"],
} satisfies Record<JourneyStage, [string, string]>;

export default async function DashboardPage() {
  const [locale, user] = await Promise.all([getLocale(), getCurrentUser()]);
  if (!user) return null;
  const en = locale === "en";
  const tr = (it: string, english: string) => en ? english : it;
  const lang = en ? "en" : "it";

  const [stageData, replies, interviews, offers, opportunities, latestCv, cvProfileRow, onboarding, attention, recent, series] = await Promise.all([
    getApplicationStageCounts(user.id),
    getRecruiterReplies(user.id),
    getInterviewInvites(user.id),
    getOffers(user.id),
    getMatchingOpportunityCount(user.id),
    prisma.cVDocument.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, select: { id: true } }),
    prisma.cVProfile.findUnique({ where: { userId: user.id } }),
    getOnboardingState(user.id),
    getAttentionQueue(user.id, locale).catch(() => null),
    prisma.application.findMany({
      where: { userId: user.id, status: { not: "diagnostic" } },
      orderBy: { createdAt: "desc" },
      take: 3,
      select: {
        id: true, status: true, submittedVia: true, submitConfirmation: true, submissionReceiptJson: true,
        emailAttempts: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, providerEmailId: true, acceptedAt: true } },
        job: { select: { title: true, company: true } },
      },
    }),
    getDashboardTimeSeries(user.id).catch(() => null),
  ]);

  const cvProfile = cvProfileRow ? rowToProfile(cvProfileRow) : null;
  const cvName = [cvProfile?.firstName, cvProfile?.lastName].filter(Boolean).join(" ") || user.name || "";
  const fallback = !onboarding?.hasVerifiedEmail
    ? { href: "/verify-email", title: tr("Verifica la tua email", "Verify your email") }
    : !onboarding.hasUploadedCv
      ? { href: "/cv", title: tr("Carica il tuo CV", "Upload your CV") }
      : !onboarding.hasSetPreferences
        ? { href: "/preferences", title: tr("Imposta le tue preferenze", "Set your preferences") }
        : { href: "/discover", title: tr("Trova la prossima offerta", "Find your next role") };
  const next = attention ? attention.items[0] ?? fallback
    : { href: "/dashboard", title: tr("Attività non disponibili", "Activity unavailable") };
  const kpis: { key: string; label: string; value: number; href: string; icon: LucideIcon; daily: number[] | null; accent: PeakKpiAccent }[] = [
    { key: "confirmed", label: tr("Invii confermati", "Confirmed sends"), value: stageData.stages.sent, href: "/applications?filter=sent", icon: Send, accent: "mint", daily: series?.daily.confirmed ?? null },
    { key: "sent_unverified", label: tr("Invii senza conferma", "Unconfirmed sends"), value: stageData.stages.sent_unverified, href: "/applications?filter=sent_unverified", icon: CircleAlert, accent: "amber", daily: null },
    { key: "replies", label: tr("Risposte recruiter", "Recruiter replies"), value: replies, href: "/inbox", icon: MessageSquare, accent: "blue", daily: series?.daily.replies ?? null },
    { key: "interviews", label: tr("Colloqui", "Interviews"), value: interviews, href: "/interview", icon: CalendarCheck, accent: "cyan", daily: series?.daily.interviews ?? null },
    { key: "offers", label: tr("Offerte", "Offers"), value: offers, href: "/applications?filter=offerta", icon: Trophy, accent: "violet", daily: null },
  ];
  const trendHasData = !!series && series.weeks.some(w => w.sent > 0 || w.replies > 0);
  const trendSeriesMeta = [
    { key: "sent" as const, label: tr("Invii confermati", "Confirmed sends"), tone: "green" as const },
    { key: "replies" as const, label: tr("Risposte", "Replies"), tone: "neutral" as const },
  ];

  return (
    <>
      <WelcomeModal show={false} />
      <DashboardLiveRefresh />
      <PostLoginCheckout />
      <AppTopbar title="Dashboard" actions={<NewSearchButton locale={locale} />} />
      <div className="dash">
        <section className="dash-kpis" aria-label={tr("Indicatori principali", "Key metrics")}>
          {kpis.map(({ key, icon: Icon, daily, ...metric }) => (
            <PeakKpiCard key={key} id={key} {...metric} icon={<Icon size={16} strokeWidth={1.7} aria-hidden />}
              series={daily} chartLabel={dailyPeakLabels(daily, metric.label, locale).chartLabel} locale={locale} />
          ))}
        </section>

        <section className="pm-card dash-command" aria-labelledby="dash-next-title">
          <div className="dash-command-next">
            <div className="dash-command-copy">
              <span className="pm-eyebrow">{tr("Prossimo passo", "Next step")}</span>
              <h2 id="dash-next-title">{next.title}</h2>
            </div>
            <Link href={next.href} className="pm-btn-primary"
              aria-label={`${attention ? tr("Apri", "Open") : tr("Riprova", "Retry")}: ${next.title}`}>
              {attention ? tr("Apri", "Open") : tr("Riprova", "Retry")} <ArrowRight size={14} strokeWidth={1.8} aria-hidden />
            </Link>
          </div>
          <Link className="dash-command-jobs" href="/discover">
            <strong>{opportunities.toLocaleString(en ? "en-GB" : "it-IT")}</strong> {tr("offerte compatibili", "matching roles")}
            <ChevronRight size={16} aria-hidden />
          </Link>
        </section>

        <div className="dash-grid">
          <div className="dash-column dash-results">
            <section aria-labelledby="dash-trend-title" className="pm-card dash-panel dash-trend">
              <header className="pm-card-head">
                <h2 id="dash-trend-title"><TrendingUp size={16} aria-hidden /> {tr("Andamento", "Activity trend")}</h2>
                {trendHasData && <TrendLegend series={trendSeriesMeta} />}
                <Link href="/analytics" className="pm-link">{tr("Analisi", "Analytics")} <ChevronRight size={14} aria-hidden /></Link>
              </header>
              {series && trendHasData ? (
                <div className="pm-pad">
                  <TrendChart buckets={series.weeks}
                    series={trendSeriesMeta.map(m => ({ ...m, values: series.weeks.map(w => w[m.key]) }))}
                    locale={locale}
                    ariaLabel={tr("Invii confermati e risposte, ultime 8 settimane", "Confirmed sends and replies, last 8 weeks")} />
                </div>
              ) : (
                <p className="pm-muted pm-pad">{series ? tr("Gli invii e le risposte compariranno qui.", "Sends and replies will appear here.") : tr("Andamento non disponibile.", "Trend unavailable.")}</p>
              )}
            </section>

            <section className="pm-card dash-panel dash-activity" aria-labelledby="dash-activity-title">
              <header className="pm-card-head">
                <h2 id="dash-activity-title"><Briefcase size={16} aria-hidden /> {tr("Ultime candidature", "Recent applications")}</h2>
                <Link href="/applications" className="pm-link">{tr("Vedi tutte", "View all")} <ChevronRight size={14} aria-hidden /></Link>
              </header>
              {recent.length > 0 ? (
                <ol className="pm-list">
                  {recent.map(app => {
                    const stage = applicationStage(app);
                    return (
                      <li key={app.id}>
                        <Link href={`/applications/${app.id}`} className="pm-row">
                          <span className="pm-row-text">
                            <strong>{app.job.title}</strong>
                            {app.job.company && <small>{app.job.company}</small>}
                          </span>
                          {stage && <span title={STAGE_LABEL[stage][lang]}><Pill tone={STAGE_TONE[stage]}>{shortStage[stage][en ? 1 : 0]}</Pill></span>}
                          <ChevronRight size={14} aria-hidden />
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="pm-muted pm-pad">{tr("Nessuna candidatura per ora.", "No applications yet.")}</p>
              )}
            </section>
          </div>

          <section className="pm-card dash-panel dash-cv-panel" aria-labelledby="dash-cv-title">
            <header className="pm-card-head">
              <h2 id="dash-cv-title"><FileText size={16} aria-hidden /> {tr("Il tuo CV", "Your CV")}</h2>
              {(cvProfile || latestCv) && <Link href="/cv" className="pm-link">{tr("Apri CV", "Open CV")} <ChevronRight size={14} aria-hidden /></Link>}
            </header>
            {cvProfile ? (
              <div className="pm-pad">
                <Link href="/cv" className="dash-cv-sheet" aria-label={tr("Apri il tuo CV", "Open your CV")}>
                  <DashboardCvFit><DashboardCvPaper profile={cvProfile} name={cvName} lang={lang} /></DashboardCvFit>
                </Link>
              </div>
            ) : latestCv ? (
              <p className="pm-muted pm-pad">{tr("Completa il profilo CV per vedere l’anteprima.", "Complete your CV profile to see the preview.")}</p>
            ) : (
              <div className="pm-pad"><Link href="/cv" className="pm-btn-ghost">{tr("Carica il CV", "Upload CV")}</Link></div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
