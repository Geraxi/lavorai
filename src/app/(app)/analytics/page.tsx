import type { Metadata } from "next";
import Link from "next/link";
import { Activity, ArrowRight, Briefcase, ChevronRight, Inbox as InboxIcon, ListChecks, Send, Sparkles } from "lucide-react";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/db";
import { rowToProfile } from "@/lib/cv-profile-types";
import { quickMatchScore } from "@/lib/match-score";
import { getAnalyticsCohort, getRecruiterReplies } from "@/lib/dashboard-metrics-shared";
import { AppTopbar } from "@/components/design/topbar";
import { Card, CardHead } from "@/components/ui-premium/card";
import { PeakKpiCard } from "@/components/ui-premium/peak-kpi";
import { TrendChart, TrendLegend, type TrendBucket, type TrendSeries } from "@/components/ui-premium/trend-chart";
import { EmptyState } from "@/components/ui-premium/empty-state";
import "./analytics.css";

export const metadata: Metadata = { title: "Analisi" };
export const dynamic = "force-dynamic";

const number = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 1 });
const percent = (n: number | null) => (n === null ? "—" : `${number(Math.round(n))}%`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

export default async function AnalyticsPage({ searchParams }: { searchParams?: Promise<{ days?: string }> }) {
  const user = await getCurrentUser();
  if (!user) return null;
  const params = await searchParams;
  const profileRow = await prisma.cVProfile.findUnique({ where: { userId: user.id } });
  const profile = profileRow ? rowToProfile(profileRow) : null;
  const hasMatchProfile = !!profile && (profile.title.trim().length > 1 || profile.skills.some((s) => s.name.trim().length > 1) || profile.experiences.some((e) => e.role.trim().length > 1));
  const [data, allTimeReplies] = await Promise.all([
    getAnalyticsCohort(user.id, Number(params?.days), hasMatchProfile ? (title, description) => quickMatchScore(profile!, `${title}\n${description}`) : undefined),
    getRecruiterReplies(user.id),
  ]);
  const complete = profile
    ? Math.round([profile.firstName && profile.lastName, profile.email, profile.phone, profile.city, profile.title, profile.summary, profile.experiences.some((e) => e.role && e.company), profile.education.some((e) => e.degree && e.school), profile.skills.length, profile.languages.length].filter(Boolean).length / 10 * 100)
    : 0;

  // Daily for 7 days; otherwise rolling 7-day windows counted back from today
  // (like the dashboard). A short leftover at the start is merged into the
  // oldest window when it has fewer than 4 days, so there is no fake dip.
  const size = data.days === 7 ? 1 : 7;
  const windows: { bucket: TrendBucket; sent: number; replies: number }[] = [];
  for (let end = data.buckets.length; end > 0; end -= size) {
    let startIdx = Math.max(0, end - size);
    if (size > 1 && startIdx > 0 && startIdx < 4) startIdx = 0;
    const slice = data.buckets.slice(startIdx, end);
    windows.unshift({
      bucket: { start: iso(slice[0].date), end: iso(slice[slice.length - 1].date) },
      sent: slice.reduce((s, d) => s + d.sent, 0),
      replies: slice.reduce((s, d) => s + d.replies, 0),
    });
    end = startIdx + size;
  }
  const series: TrendSeries[] = [
    { key: "sent", label: "Invii confermati", tone: "green", values: windows.map((w) => w.sent) },
    { key: "replies", label: "Prime risposte", tone: "neutral", values: windows.map((w) => w.replies) },
  ];
  const outside = data.providerAccepted + data.pending + data.legacyUnverified + data.deliveryProblems;
  const outcomes = [
    { label: "Accettate dall’ATS", count: data.portalConfirmed, confirmed: true },
    { label: "Email consegnate", count: data.emailDelivered },
    { label: "Accettate dal provider", count: data.providerAccepted },
    { label: "Inviate, nessun rimbalzo", count: data.sentNoBounce },
    { label: "Esito sconosciuto", count: data.outcomeUnknown },
    { label: "Invii registrati, senza conferma", count: data.legacyUnverified },
    { label: "Esito da verificare", count: data.pending },
    { label: "Problemi di consegna", count: data.deliveryProblems },
  ].filter(outcome => outcome.count > 0);
  const recorded = outcomes.reduce((total, outcome) => total + outcome.count, 0);

  const needsFocus = data.match !== null && data.match < 60;
  const hasUnverified = !data.sent && outside > 0;
  const next = hasUnverified
    ? { title: "Controlla gli esiti degli invii", text: "Ci sono invii registrati senza una prova di consegna verificata. Controlla lo stato nelle candidature prima di riprovare.", href: "/applications?stage=unverified", label: "Controlla gli invii" }
    : !data.sent
      ? { title: "Trova la tua prossima opportunità", text: "In questo periodo non ci sono invii confermati. Esplora le offerte compatibili con il tuo profilo.", href: "/jobs", label: "Esplora le offerte" }
      : needsFocus
        ? { title: "Concentrati sui ruoli più in linea", text: `Il match stimato medio degli invii del periodo è ${percent(data.match)}. Rivedi ruoli target e criteri di ricerca.`, href: "/preferences", label: "Migliora i criteri" }
        : complete < 100
          ? { title: "Completa il tuo profilo", text: "Aggiungi le informazioni mancanti nel CV per rendere più precise le prossime candidature.", href: "/cv", label: "Completa il profilo" }
          : { title: "Segui le conversazioni aperte", text: "Controlla le risposte nell’Inbox e prepara il prossimo passo con le aziende interessate.", href: "/inbox", label: "Apri Inbox" };

  const periodLabel = `ultimi ${data.days} giorni`;

  return (
    <>
      <AppTopbar title="Analisi" breadcrumb="Lavoro" />
      <div className="pm-page analytics">
        <header className="pm-page-head an-header">
          <div>
            <h1>Analisi</h1>
          </div>
          <nav className="pm-page-actions" aria-label="Periodo di analisi">
            <div className="pm-seg">
              {[7, 30, 90].map((d) => (
                <Link key={d} href={`/analytics?days=${d}`} aria-current={d === data.days ? "page" : undefined}>{d} giorni</Link>
              ))}
            </div>
            <Link className="pm-link" href="/applications">Vedi candidature <ArrowRight size={13} aria-hidden /></Link>
            <Link className="pm-btn-primary" href="/inbox">Apri Inbox <ArrowRight size={13} aria-hidden /></Link>
          </nav>
        </header>

        <section className="an-overview" aria-label={`Dall’invio al colloquio · ${periodLabel}`}>
          <ol className="an-steps">
            <li>
              <PeakKpiCard id="analytics-sent" metricId="cohort-sent" label="Invii confermati" value={number(data.sent)}
                hint={`${number(data.portalConfirmed)} ricevute ATS`}
                icon={<Send size={15} strokeWidth={1.6} aria-hidden />} accent="mint"
                badge={`${data.days} giorni`} series={windows.map((w) => w.sent)} chartLabel={`Invii confermati, ${periodLabel}`} />
            </li>
            <li aria-hidden className="an-step-arrow"><ChevronRight size={16} /></li>
            <li>
              <PeakKpiCard id="analytics-replied" metricId="cohort-replied" label="Con risposta" value={number(data.replied)}
                hint={data.sent ? `${percent(data.responseRate)} degli invii confermati` : "nessun invio confermato"}
                icon={<InboxIcon size={15} strokeWidth={1.6} aria-hidden />}
                badge={`${data.days} giorni`} series={windows.map((w) => w.replies)} chartLabel={`Prime risposte, ${periodLabel}`} />
            </li>
            <li aria-hidden className="an-step-arrow"><ChevronRight size={16} /></li>
            <li>
              <PeakKpiCard id="analytics-interviews" metricId="cohort-interviews" label="Colloqui" value={number(data.interviews)}
                hint={data.sent ? `${percent(data.interviews / data.sent * 100)} degli invii confermati` : "nessun invio confermato"}
                icon={<ListChecks size={15} strokeWidth={1.6} aria-hidden />} accent="violet" badge={`${data.days} giorni`} />
            </li>
          </ol>
          <p className="pm-foot an-cohort">
            Solo candidature con prova di consegna nel periodo; una risposta umana dopo l’invio per candidatura.
            Nello storico completo: <b data-metric="alltime-replies">{allTimeReplies}</b> candidature con risposta.
          </p>
        </section>

        <div className="an-grid an-delivery-grid">
          <Card className="an-trend" labelledBy="an-trend-title">
            <CardHead id="an-trend-title" icon={Activity} title={size === 1 ? "Attività giornaliera" : "Attività settimanale"} actions={data.sent > 0 ? <TrendLegend series={series} /> : undefined} />
            <div className="pm-pad">
              {data.sent === 0 ? (
                <EmptyState icon={Send} title="Nessun invio confermato nel periodo" text="Il grafico mostra solo invii con prova di consegna. Prova un periodo più lungo." />
              ) : (
                <TrendChart buckets={windows.map((w) => w.bucket)} series={series} locale="it" variant="bars" ariaLabel={`Invii confermati e prime risposte, ${periodLabel}`} />
              )}
            </div>
            <p className="pm-foot an-chart-note">{size === 1 ? "Un punto per giorno" : "Finestre di 7 giorni fino a oggi"}, ora di Roma. Le risposte sono contate quando arrivano.</p>
          </Card>

          <Card className="an-outcomes-card" labelledBy="an-outcomes-title">
            <CardHead id="an-outcomes-title" icon={ListChecks} title="Esito degli invii registrati" actions={<span className="pm-count" data-metric="recorded-outcomes">{number(recorded)}</span>} />
            <div className="an-outcomes">
              {recorded === 0 && outcomes.length === 0 ? (
                <p className="pm-foot">Nessun invio registrato nel periodo.</p>
              ) : (
                <ul aria-label="Esiti distinti">{outcomes.map(outcome => (
                  <li key={outcome.label} data-confirmed={outcome.confirmed ? "true" : undefined}>
                    <b>{number(outcome.count)}</b>{" "}<span>{outcome.label}</span>
                  </li>
                ))}</ul>
              )}
              <p className="pm-foot">Un’email consegnata al server non è una ricevuta ATS. Una risposta HTTP generica non prova la consegna.</p>
            </div>
          </Card>
        </div>

        <div className="an-grid an-detail-grid">
          <Card className="an-role-card" labelledBy="an-roles-title">
            <CardHead id="an-roles-title" icon={Briefcase} title="Risultati per ruolo" actions={<span className="pm-count">{data.roles.length}</span>} />
            {data.roles.length === 0 ? (
              <div className="pm-pad"><p className="pm-muted an-small">Nessun invio confermato in questo periodo.</p></div>
            ) : (
              <div className="an-table-scroll">
                <table className="an-table">
                  <thead>
                    <tr>
                      <th scope="col">Ruolo</th>
                      <th scope="col" className="is-num">Invii</th>
                      <th scope="col" className="is-num">Match<span className="an-hide-sm"> medio</span></th>
                      <th scope="col" className="is-num an-hide-sm">Risposte</th>
                      <th scope="col" className="is-num">Tasso<span className="an-hide-sm"> risposta</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...data.roles].sort((x, y) => y.sent - x.sent).slice(0, 8).map((r) => (
                      <tr key={r.role}>
                        <th scope="row">{r.role}</th>
                        <td className="is-num">{r.sent}</td>
                        <td className="is-num">
                          <span className="an-inline-meter">
                            <span className="an-track" aria-hidden><span style={{ width: `${r.match ?? 0}%` }} /></span>
                            {percent(r.match)}
                          </span>
                        </td>
                        <td className="is-num an-hide-sm">{r.replies}</td>
                        <td className="is-num">{r.sent ? percent(r.replies / r.sent * 100) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {data.roles.length > 8 && <p className="pm-foot">Mostrate le 8 ricerche con più invii.</p>}
            {data.roles.length > 0 && <>
            <div className="an-tiles" aria-label="Risposte per livello di match">
              {data.segments.map((s, i) => (
                <div className="an-compare" key={i}>
                  <strong>{i === 0 ? "Match ≥ 70%" : "Match < 70%"}</strong>
                  <span>{s.count ? `${s.responses} risposte su ${s.count} invii` : "Nessun invio"}</span>
                  {s.count > 0 && <b>{percent(s.rate)}</b>}
                </div>
              ))}
              <p className="pm-foot an-caveat">Con meno di 10 invii per gruppo il confronto non è affidabile. Non dimostra causalità.</p>
            </div>
            </>}
          </Card>

          <Card labelledBy="an-quality-title">
            <CardHead id="an-quality-title" icon={Sparkles} title="Qualità della ricerca" />
            <ul className="an-meters">
              <Meter label="Match medio stimato" value={data.match} tone={needsFocus ? "amber" : "green"} hint="sul CV attuale" />
              <Meter label="CV personalizzati" value={data.tailored} hint="invii con un CV generato" />
              <Meter label="Profilo completo" value={complete} hint="10 sezioni del profilo" />
            </ul>
            <p className="pm-foot an-quality-note">Il match non indica la probabilità di assunzione.</p>
          </Card>
        </div>

        <section className="pm-card pm-card-featured an-next" aria-labelledby="an-next-title">
          <div>
            <span className="pm-eyebrow">La prossima mossa</span>
            <h2 id="an-next-title">{next.title}</h2>
            <p className="pm-muted">{next.text}</p>
          </div>
          <div className="an-next-actions">
            <Link className="pm-btn-primary" href={next.href}>{next.label}<ArrowRight size={14} aria-hidden /></Link>
          </div>
        </section>
      </div>
    </>
  );
}

function Meter({ label, value, hint, tone = "green" }: { label: string; value: number | null; hint: string; tone?: "green" | "amber" }) {
  return (
    <li className="an-meter">
      <div className="an-meter-top"><span>{label}</span><b>{percent(value)}</b></div>
      <span className={`an-track tone-${tone}`} aria-hidden><span style={{ width: `${value ?? 0}%` }} /></span>
      <span className="an-meter-hint">{hint}</span>
    </li>
  );
}
