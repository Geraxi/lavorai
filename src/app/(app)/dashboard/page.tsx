import type { Metadata } from "next";
import Link from "next/link";
import { getLocale } from "next-intl/server";
import { ArrowRight, ArrowUpRight, Briefcase, CalendarCheck, ChevronRight, CircleAlert, FileText, Inbox, LayoutGrid, MessageSquare, Send, TrendingUp, Trophy, type LucideIcon } from "lucide-react";
import { AppTopbar } from "@/components/design/topbar";
import { WelcomeModal } from "@/components/welcome-modal";
import { ProductTour } from "@/components/product-tour";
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
import { EmptyState } from "@/components/ui-premium/empty-state";
import { ProgressStepper } from "@/components/ui-premium/progress-stepper";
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

  const [stageData, replies, interviews, offers, opportunities, latestCv, cvProfileRow, onboarding, attention, recent, series, tourMeta] = await Promise.all([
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
    // Resilience: the product-tour "seen" flag is non-critical UI state. Fail
    // open (null) so a missing column or transient DB error can never take down
    // the whole dashboard — mirrors getDashboardTimeSeries above.
    prisma.user.findUnique({ where: { id: user.id }, select: { productTourSeenAt: true } }).catch(() => null),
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
  const setupSteps = [
    { id: "email", label: tr("Email", "Email"), href: "/verify-email", done: !!onboarding?.hasVerifiedEmail },
    { id: "cv", label: tr("CV", "CV"), href: "/cv", done: !!onboarding?.hasUploadedCv },
    { id: "prefs", label: tr("Preferenze", "Preferences"), href: "/preferences", done: !!onboarding?.hasSetPreferences },
  ];
  const setupDone = setupSteps.filter((step) => step.done).length;
  const setupComplete = setupDone === setupSteps.length;
  const fallback = !onboarding?.hasVerifiedEmail
    ? { href: "/verify-email", title: tr("Verifica la tua email", "Verify your email") }
    : !onboarding.hasUploadedCv
      ? { href: "/cv", title: tr("Carica il tuo CV", "Upload your CV") }
      : !onboarding.hasSetPreferences
        ? { href: "/preferences", title: tr("Imposta le tue preferenze", "Set your preferences") }
        : { href: "/discover", title: tr("Trova la prossima offerta", "Find your next role") };
  const next = attention ? attention.items[0] ?? fallback
    : { href: "/dashboard", title: tr("Attività non disponibili", "Activity unavailable") };
  const greetingName = (user.name || "").trim().split(/\s+/)[0];
  const greeting = greetingName
    ? tr(`Ciao, ${greetingName}`, `Hi, ${greetingName}`)
    : tr("La tua dashboard", "Your dashboard");
  // Mint for evidence / primary metrics; amber only when the status is a real warning.
  const kpis: { key: string; label: string; hint: string; value: number; href: string; icon: LucideIcon; daily: number[] | null; accent: PeakKpiAccent }[] = [
    { key: "confirmed", label: tr("Invii confermati", "Confirmed sends"), hint: tr("Con ricevuta ATS", "With ATS receipt"), value: stageData.stages.sent, href: "/applications?filter=sent", icon: Send, accent: "mint", daily: series?.daily.confirmed ?? null },
    { key: "sent_unverified", label: tr("Invii senza conferma", "Unconfirmed sends"), hint: tr("Senza ricevuta verificabile", "No verifiable receipt"), value: stageData.stages.sent_unverified, href: "/applications?filter=sent_unverified", icon: CircleAlert, accent: "amber", daily: null },
    { key: "replies", label: tr("Risposte recruiter", "Recruiter replies"), hint: tr("Candidature con risposta", "Applications with replies"), value: replies, href: "/inbox", icon: MessageSquare, accent: "cyan", daily: series?.daily.replies ?? null },
    { key: "interviews", label: tr("Colloqui", "Interviews"), hint: tr("Da invito o segnati da te", "Invited or marked by you"), value: interviews, href: "/interview", icon: CalendarCheck, accent: "violet", daily: series?.daily.interviews ?? null },
    { key: "offers", label: tr("Offerte", "Offers"), hint: tr("Segnate da te", "Marked by you"), value: offers, href: "/applications?filter=offerta", icon: Trophy, accent: "blue", daily: null },
  ];
  const trendHasData = !!series && series.weeks.some(w => w.sent > 0 || w.replies > 0);
  const experienceCount = cvProfile?.experiences.length ?? 0;
  const skillCount = cvProfile?.skills.length ?? 0;
  const firstExperience = cvProfile?.experiences[0];

  return (
    <>
      <WelcomeModal show={false} />
      <ProductTour userKey={user.id} seen={Boolean(tourMeta?.productTourSeenAt)} />
      <DashboardLiveRefresh />
      <PostLoginCheckout />
      <AppTopbar title="Dashboard" actions={<NewSearchButton locale={locale} />} />
      <div className="dash">
        <header className="dash-greeting" aria-labelledby="dash-hero-title">
          <span className="pm-eyebrow dash-greeting-mark"><LayoutGrid size={12} strokeWidth={2} aria-hidden />{tr("Panoramica", "Overview")}</span>
          <h1 id="dash-hero-title">{greeting}</h1>
        </header>

        <section className="dash-kpis" aria-label={tr("Indicatori principali", "Key metrics")}>
          {kpis.map(({ key, icon: Icon, daily, ...metric }) => (
            <DashboardStatTile key={key} id={key} {...metric} icon={<Icon size={14} strokeWidth={1.8} />} daily={daily} locale={locale} />
          ))}
        </section>

        <section className="dash-command" aria-labelledby="dash-next-title">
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
            <strong>{opportunities.toLocaleString(en ? "en-GB" : "it-IT")}</strong>
            <span>{tr("Offerte compatibili", "Matching roles")}</span>
            <span className="dash-command-icon" aria-hidden><ArrowUpRight size={14} strokeWidth={2} /></span>
          </Link>
        </section>

        {!setupComplete && onboarding ? (
          <ProgressStepper
            title={tr("Configura il profilo", "Set up your profile")}
            progressLabel={tr(`${setupDone} di 3 completati`, `${setupDone} of 3 complete`)}
            steps={setupSteps.map((step, index) => ({
              ...step,
              current: !step.done && setupSteps.slice(0, index).every((item) => item.done),
            }))}
          />
        ) : null}

        <div className="dash-grid">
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
              <EmptyState
                icon={TrendingUp}
                title={series ? tr("Ancora nessun andamento", "No trend yet") : tr("Andamento non disponibile", "Trend unavailable")}
                text={series
                  ? tr("Gli invii e le risposte compariranno qui man mano che candidi.", "Sends and replies will appear here as you apply.")
                  : tr("Non è stato possibile caricare la serie temporale.", "The time series could not be loaded.")}
                cta={series ? { href: "/discover", label: tr("Inizia a candidarti", "Start applying") } : undefined}
              />
            )}
          </section>

          <section className="pm-card dash-panel dash-feed" aria-label={tr("Attività", "Activity")}>
            {activityItems.length > 0 ? (
              <ActivityPanel
                items={activityItems}
                labels={{
                  title: tr("Attività", "Activity"),
                  newBadgeTemplate: tr("{count} nuove", "{count} new"),
                  tabs: {
                    all: tr("Tutte", "All"),
                    reply: tr("Risposte", "Replies"),
                    needs_action: tr("Da fare", "Needs action"),
                    delivered: tr("Consegnate", "Delivered"),
                  },
                  empty: tr("Nessuna attività in questa selezione.", "No activity in this selection."),
                  unread: tr("Non letto", "Unread"),
                  pagination: {
                    label: tr("Pagine attività", "Activity pages"),
                    previous: tr("Pagina precedente", "Previous page"),
                    next: tr("Pagina successiva", "Next page"),
                    pageTemplate: tr("Pagina {page} di {pages}", "Page {page} of {pages}"),
                  },
                }}
              />
            ) : (
              <>
                <header className="pm-card-head">
                  <h2><Inbox size={16} aria-hidden /> {tr("Attività", "Activity")}</h2>
                </header>
                <EmptyState
                  icon={Inbox}
                  title={tr("Nessuna attività ancora", "No activity yet")}
                  text={tr("Risposte, azioni richieste e invii consegnati compariranno qui.", "Replies, needed actions and delivered sends will show up here.")}
                  cta={{ href: "/discover", label: tr("Trova offerte", "Find roles") }}
                  secondary={{ href: "/inbox", label: tr("Apri inbox", "Open inbox") }}
                />
              </>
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
                      <Link href={`/applications/${app.id}`} className="pm-row dash-app-row">
                        <span className="dash-app-logo">
                          <CompanyLogo company={company} color={companyColor(company)} size={36} rounded={999} url={app.job.url} />
                        </span>
                        <span className="pm-row-text">
                          <strong>{app.job.title}</strong>
                          {app.job.company && <small>{app.job.company}</small>}
                        </span>
                        {stage && (
                          <span className="dash-app-status" title={STAGE_LABEL[stage][lang]}>
                            <Pill tone={STAGE_TONE[stage]}>{shortStage[stage][en ? 1 : 0]}</Pill>
                          </span>
                        )}
                        <ChevronRight className="dash-app-go" size={14} aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <EmptyState
                icon={Briefcase}
                title={tr("Nessuna candidatura per ora", "No applications yet")}
                text={tr("Quando invii o prepari una candidatura, la trovi qui.", "When you send or prepare an application, it shows up here.")}
                cta={{ href: "/discover", label: tr("Trova la prossima offerta", "Find your next role") }}
              />
            )}
          </section>

          <section className="pm-card dash-panel dash-cv-panel" aria-labelledby="dash-cv-title">
            <header className="pm-card-head">
              <h2 id="dash-cv-title"><FileText size={16} aria-hidden /> {tr("Il tuo CV", "Your CV")}</h2>
              {(cvProfile || latestCv) && <Link href="/cv" className="pm-link">{tr("Gestisci CV", "Manage CV")} <ChevronRight size={14} aria-hidden /></Link>}
            </header>
            {cvProfile || cvText ? (
              <div className="pm-pad dash-cv-summary-card">
                <DashboardCvPreview lang={lang} plainText={!cvProfile} summary={<>
                    <span className="dash-cv-summary-layout">
                      <span className="dash-cv-thumb" aria-hidden>
                        <span className="dash-cv-thumb-paper">
                          {cvName ? <span className="dash-cv-thumb-name">{cvName}</span> : null}
                          {cvRole ? <span className="dash-cv-thumb-role">{cvRole}</span> : null}
                          {firstExperience?.company ? (
                            <span className="dash-cv-thumb-line">{firstExperience.role || firstExperience.company}</span>
                          ) : cvProfile?.summary ? (
                            <span className="dash-cv-thumb-line">{cvProfile.summary.slice(0, 72)}</span>
                          ) : null}
                        </span>
                      </span>
                      <span className="dash-cv-identity-text">
                        <strong>{cvName || tr("Curriculum", "Résumé")}</strong>
                        {(cvRole || (!cvProfile && latestCv)) && (
                          <span>{cvRole || latestCv?.originalFilename}</span>
                        )}
                        {cvProfile ? (
                          <span className="dash-cv-count">
                            {[
                              experienceCount > 0
                                ? `${experienceCount} ${experienceCount === 1 ? tr("esperienza", "role") : tr("esperienze", "roles")}`
                                : null,
                              skillCount > 0
                                ? `${skillCount} ${skillCount === 1 ? tr("competenza", "skill") : tr("competenze", "skills")}`
                                : null,
                            ].filter(Boolean).join(" · ") || tr("Profilo CV", "CV profile")}
                          </span>
                        ) : null}
                      </span>
                    </span>
                </>}>
                  {cvProfile ? <DashboardCvPaper profile={cvProfile} name={cvName} lang={lang} />
                    : <div className="dash-cv-paper dash-cv-extracted"><p>{cvText}</p></div>}
                </DashboardCvPreview>
              </div>
            ) : latestCv ? (
              <EmptyState
                icon={FileText}
                title={tr("Anteprima non disponibile", "Preview unavailable")}
                text={tr("Completa il profilo CV per vedere l’anteprima qui.", "Complete your CV profile to see a preview here.")}
                cta={{ href: "/cv", label: tr("Completa profilo", "Complete profile") }}
              />
            ) : (
              <EmptyState
                icon={FileText}
                title={tr("Nessun CV caricato", "No CV uploaded")}
                text={tr("Carica il CV per personalizzare candidature e anteprima.", "Upload a CV to personalize applications and this preview.")}
                cta={{ href: "/cv", label: tr("Carica il CV", "Upload your CV") }}
              />
            )}
          </section>
        </div>
      </div>
    </>
  );
}
