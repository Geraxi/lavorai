import type { Metadata } from "next";
import Link from "next/link";
import { getLocale } from "next-intl/server";
import { ArrowRight, Briefcase, CalendarCheck, ChevronRight, CircleAlert, FileText, MessageSquare, Send, TrendingUp, Trophy, type LucideIcon } from "lucide-react";
import { AppTopbar } from "@/components/design/topbar";
import { WelcomeModal } from "@/components/welcome-modal";
import { DashboardLiveRefresh } from "@/components/dashboard-live-refresh";
import { PostLoginCheckout } from "@/components/post-login-checkout";
import { NewSearchButton } from "@/components/new-search-button";
import { DashboardCvPreview } from "@/components/dashboard-cv-preview";
import { DashboardCvPaper } from "@/components/dashboard-cv-paper";
import { DashboardActivityChart } from "@/components/dashboard-activity-chart";
import { DashboardStatTile } from "@/components/dashboard-stat-tile";
import type { PeakKpiAccent } from "@/components/ui-premium/peak-kpi";
import { Pill } from "@/components/ui-premium/pill";
import { STAGE_TONE } from "@/components/ui-premium/tone";
import { ActivityPanel } from "@/components/ui-premium/activity-panel";
import { CompanyLogo, companyColor } from "@/components/design/company-logo";
import { getAttentionQueue } from "@/lib/attention-repository";
import { buildDashboardActivityFeed } from "@/lib/dashboard-activity-feed";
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
    prisma.cVDocument.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, select: { id: true, originalFilename: true } }),
    prisma.cVProfile.findUnique({ where: { userId: user.id } }),
    getOnboardingState(user.id),
    getAttentionQueue(user.id, locale).catch(() => null),
    prisma.application.findMany({
      where: { userId: user.id, status: { not: "diagnostic" } },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: {
        id: true, status: true, submittedVia: true, submitConfirmation: true, submissionReceiptJson: true,
        confirmedAt: true, submittedAt: true,
        emailAttempts: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, providerEmailId: true, acceptedAt: true } },
        job: { select: { title: true, company: true, url: true } },
      },
    }),
    getDashboardTimeSeries(user.id).catch(() => null),
  ]);
  const recentApps = recent.slice(0, 3);
  const activityItems = buildDashboardActivityFeed({
    attention,
    recent,
    locale: lang,
  });

  const profile = cvProfileRow ? rowToProfile(cvProfileRow) : null;
  const cvProfile = profile && (
    [profile.firstName, profile.lastName, profile.title, profile.summary, profile.email, profile.phone, profile.city].some(value => value.trim()) ||
    profile.experiences.length || profile.education.length || profile.skills.length || profile.languages.length || profile.links.length
  ) ? profile : null;
  const cvName = [cvProfile?.firstName, cvProfile?.lastName].filter(Boolean).join(" ") || user.name || "";
  const cvRole = cvProfile?.title.trim() || cvProfile?.experiences.find(item => item.role.trim())?.role;
  // Only legacy uploads without a populated profile need the extracted text. The lookup is still owner-scoped.
  const cvText = !cvProfile && latestCv
    ? (await prisma.cVDocument.findFirst({ where: { id: latestCv.id, userId: user.id }, select: { extractedText: true } }))?.extractedText.trim()
    : null;
  const fallback = !onboarding?.hasVerifiedEmail
    ? { href: "/verify-email", title: tr("Verifica la tua email", "Verify your email") }
    : !onboarding.hasUploadedCv
      ? { href: "/cv", title: tr("Carica il tuo CV", "Upload your CV") }
      : !onboarding.hasSetPreferences
        ? { href: "/preferences", title: tr("Imposta le tue preferenze", "Set your preferences") }
        : { href: "/discover", title: tr("Trova la prossima offerta", "Find your next role") };
  const next = attention ? attention.items[0] ?? fallback
    : { href: "/dashboard", title: tr("Attività non disponibili", "Activity unavailable") };
  const kpis: { key: string; label: string; hint: string; value: number; href: string; icon: LucideIcon; daily: number[] | null; accent: PeakKpiAccent }[] = [
    { key: "confirmed", label: tr("Invii confermati", "Confirmed sends"), hint: tr("Con ricevuta ATS", "With ATS receipt"), value: stageData.stages.sent, href: "/applications?filter=sent", icon: Send, accent: "mint", daily: series?.daily.confirmed ?? null },
    { key: "sent_unverified", label: tr("Invii senza conferma", "Unconfirmed sends"), hint: tr("Senza ricevuta verificabile", "No verifiable receipt"), value: stageData.stages.sent_unverified, href: "/applications?filter=sent_unverified", icon: CircleAlert, accent: "amber", daily: null },
    { key: "replies", label: tr("Risposte recruiter", "Recruiter replies"), hint: tr("Candidature con risposta", "Applications with replies"), value: replies, href: "/inbox", icon: MessageSquare, accent: "blue", daily: series?.daily.replies ?? null },
    { key: "interviews", label: tr("Colloqui", "Interviews"), hint: tr("Da invito o segnati da te", "Invited or marked by you"), value: interviews, href: "/interview", icon: CalendarCheck, accent: "cyan", daily: series?.daily.interviews ?? null },
    { key: "offers", label: tr("Offerte", "Offers"), hint: tr("Segnate da te", "Marked by you"), value: offers, href: "/applications?filter=offerta", icon: Trophy, accent: "violet", daily: null },
  ];
  const trendHasData = !!series && series.weeks.some(w => w.sent > 0 || w.replies > 0);

  return (
    <>
      <WelcomeModal show={false} />
      <DashboardLiveRefresh />
      <PostLoginCheckout />
      <AppTopbar title="Dashboard" actions={<NewSearchButton locale={locale} />} />
      <div className="dash">
        <section className="dash-kpis" aria-label={tr("Indicatori principali", "Key metrics")}>
          {kpis.map(({ key, icon: Icon, daily, ...metric }) => (
            <DashboardStatTile key={key} id={key} {...metric} icon={<Icon size={15} strokeWidth={1.8} />} daily={daily} locale={locale} />
          ))}
        </section>

        <section className="dash-command" aria-labelledby="dash-next-title">
          <div className="pm-card dash-command-next">
            <div className="dash-command-copy">
              <span className="pm-eyebrow">{tr("Prossimo passo", "Next step")}</span>
              <h2 id="dash-next-title">{next.title}</h2>
            </div>
            <Link href={next.href} className="pm-btn-primary"
              aria-label={`${attention ? tr("Apri", "Open") : tr("Riprova", "Retry")}: ${next.title}`}>
              {attention ? tr("Apri", "Open") : tr("Riprova", "Retry")} <ArrowRight size={14} strokeWidth={1.8} aria-hidden />
            </Link>
          </div>
          <Link className="pm-card dash-command-jobs" href="/discover">
            <strong>{opportunities.toLocaleString(en ? "en-GB" : "it-IT")}</strong> <span>{tr("Offerte compatibili", "Matching roles")}</span>
            <ChevronRight size={16} aria-hidden />
          </Link>
        </section>

        <div className="dash-grid">
          <div className="dash-column dash-results">
            <section aria-labelledby="dash-trend-title" className="pm-card dash-panel dash-trend">
              <header className="pm-card-head">
                <h2 id="dash-trend-title"><TrendingUp size={16} aria-hidden /> {tr("Andamento", "Activity trend")}</h2>
                <Link href="/analytics" className="pm-link">{tr("Analisi", "Analytics")} <ChevronRight size={14} aria-hidden /></Link>
              </header>
              {series && trendHasData ? (
                <div className="pm-pad">
                  <DashboardActivityChart weeks={series.weeks} locale={locale} />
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
              {recentApps.length > 0 ? (
                <ol className="pm-list">
                  {recentApps.map(app => {
                    const stage = applicationStage(app);
                    const company = app.job.company?.trim() || "—";
                    return (
                      <li key={app.id}>
                        <Link href={`/applications/${app.id}`} className="pm-row">
                          <CompanyLogo company={company} color={companyColor(company)} size={30} rounded={999} url={app.job.url} />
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

            <section className="pm-card dash-panel dash-feed" aria-label={tr("Attività", "Activity")}>
              <ActivityPanel
                items={activityItems}
                labels={{
                  title: tr("Attività", "Activity"),
                  newBadge: (count) => en ? `${count} new` : `${count} nuove`,
                  tabs: {
                    all: tr("Tutte", "All"),
                    reply: tr("Risposte", "Replies"),
                    needs_action: tr("Da fare", "Needs action"),
                    delivered: tr("Consegnate", "Delivered"),
                  },
                  empty: tr("Nessuna attività in questa selezione.", "No activity in this selection."),
                  unread: tr("Non letto", "Unread"),
                }}
              />
            </section>
          </div>

          <section className="pm-card dash-panel dash-cv-panel" aria-labelledby="dash-cv-title">
            <header className="pm-card-head">
              <h2 id="dash-cv-title"><FileText size={16} aria-hidden /> {tr("Il tuo CV", "Your CV")}</h2>
              {(cvProfile || latestCv) && <Link href="/cv" className="pm-link">{tr("Gestisci CV", "Manage CV")} <ChevronRight size={14} aria-hidden /></Link>}
            </header>
            {cvProfile || cvText ? (
              <div className="pm-pad dash-cv-summary-card">
                <DashboardCvPreview lang={lang} plainText={!cvProfile} summary={<>
                    <span className="dash-cv-identity">
                      <span className="dash-cv-icon"><FileText size={20} aria-hidden /></span>
                      <span className="dash-cv-identity-text">
                        <strong>{cvName || tr("Curriculum", "Résumé")}</strong>
                        {(cvRole || (!cvProfile && latestCv)) && (
                          <span>{cvRole || latestCv?.originalFilename}</span>
                        )}
                      </span>
                    </span>
                    {cvProfile && cvProfile.experiences.length > 0 && (
                      <span className="dash-cv-count">{cvProfile.experiences.length} {cvProfile.experiences.length === 1
                        ? tr("esperienza", "role")
                        : tr("esperienze", "roles")}</span>
                    )}
                </>}>
                  {cvProfile ? <DashboardCvPaper profile={cvProfile} name={cvName} lang={lang} />
                    : <div className="dash-cv-paper dash-cv-extracted"><p>{cvText}</p></div>}
                </DashboardCvPreview>
              </div>
            ) : latestCv ? (
              <p className="pm-muted pm-pad">{tr("L’anteprima non è disponibile. Completa il profilo CV.", "Preview unavailable. Complete your CV profile.")}</p>
            ) : (
              <div className="pm-pad"><Link href="/cv" className="pm-btn-ghost">{tr("Carica il CV", "Upload your CV")}</Link></div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
