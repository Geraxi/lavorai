"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AppTopbar } from "@/components/design/topbar";
import { CompanyLogo, companyColor } from "@/components/design/company-logo";
import { ArrowLeft, ArrowRight, BriefcaseBusiness, ChevronDown, ChevronRight, CircleCheck, FileQuestion, LockKeyhole, Search, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { displayOption, displayQuestion } from "@/lib/question-display-language";
import { EmptyState } from "@/components/ui-premium/empty-state";
import { AiPromptComposer } from "@/components/ui-premium/ai-prompt-composer";

interface ApplicationExample { id: string; company: string; title: string; location?: string | null; description?: string | null; url?: string }
interface Question {
  id: string;
  labelKey: string;
  applicationId: string;
  fingerprint: string;
  requiresApplicationScope: boolean;
  label: string;
  kind: string;
  options?: string[];
  answer: string;
  source: string;
  suggestion?: string | null;
  suggestionSource?: "cv" | "cv_ai" | "profile" | "preferences" | "previous_user" | null;
  suggestionBasis?: string | null;
  conflict?: boolean;
  applications: ApplicationExample[];
}
type Continuation = { applicationId: string; company: string; title: string; canResume: boolean; proofDigest: string | null; reason: string | null; guidance?: { detail: string; href: string | null; label: string | null } | null };
type View = "pending" | "review" | "completed" | "focus";

const QUESTIONS_PER_PAGE = 5;

const categories = [
  { key: "experience", label: "Esperienza", pattern: /esperienz|experience|anni|years|ruol|role|senior|competenz|skill|strument|tool/i },
  { key: "remote", label: "Lavoro da remoto", pattern: /remot|remote|sede|office|ufficio|trasfer|reloc|hybrid|ibrid|location|città|city/i },
  { key: "legal", label: "Idoneità legale", pattern: /visa|visto|permess|permit|autorizz|authori|cittadin|citizen|sponsor|legal|legge|residen|work in|lavorare in/i },
  { key: "availability", label: "Disponibilità", pattern: /disponib|availab|notice|preavviso|iniziar|start date/i },
  { key: "salary", label: "Stipendio", pattern: /stipend|salar|compens|retribuz/i },
  { key: "other", label: "Altre domande", pattern: /.*/ },
];

function categoryFor(label: string) { return categories.find((category) => category.pattern.test(label)) ?? categories[categories.length - 1]; }
function questionWording(question: Question, locale: string) { return question.requiresApplicationScope ? { text: question.label, translated: false } : displayQuestion(question.label, locale); }
function suggestionLabel(question: Question) { return question.suggestionSource === "cv_ai" ? "Bozza dal tuo CV" : question.suggestionSource === "cv" ? "Dal tuo CV" : question.suggestionSource === "preferences" ? "Dalle tue preferenze" : question.suggestionSource === "profile" ? "Dal tuo profilo" : "Risposta esplicita precedente"; }
function needsReview(question: Question) { return Boolean(question.suggestion || (question.answer.trim() && !["user", "cv"].includes(question.source))); }
function isEnglishQuestion(label: string) { return /\b(the|and|with|for|from|this|that|are|you|your|will|have|working|office|role|position)\b/i.test(label); }
function optionLanguage(question: Question, locale: string) { return locale === "it" && isEnglishQuestion(question.label) ? "en" : locale; }
function applicationLabel(application: ApplicationExample) { return application.location ? `${application.title} · ${application.location}` : application.title; }
function applicationDescription(application: ApplicationExample) {
  const text = application.description?.replace(/\s+/g, " ").trim() ?? "";
  return text.length > 280 ? `${text.slice(0, 277).trimEnd()}…` : text;
}

function AnswerField({ question, value, onChange, locale }: { question: Question; value: string; onChange: (value: string) => void; locale: string }) {
  const options = question.kind === "checkbox" ? ["Yes", "No"] : (question.options ?? []).filter((option): option is string => typeof option === "string" && Boolean(option.trim()));
  const answersLocale = optionLanguage(question, locale);
  if (options.length > 0 && options.length <= 8) {
    return <fieldset className="qa-options" aria-label={questionWording(question, locale).text}>
      {options.map((option) => {
        const id = `qa-answer-${question.id}-${option.replace(/[^a-z0-9]/gi, "-")}`;
        const selected = value === option;
        return <label key={option} htmlFor={id} className={selected ? "is-selected" : ""}>
          <input id={id} type="radio" name={`qa-answer-${question.id}`} value={option} checked={selected} onChange={() => onChange(option)} />
          <span className="qa-radio" aria-hidden />{displayOption(option, answersLocale)}
        </label>;
      })}
    </fieldset>;
  }
  if (question.kind === "textarea") {
    const en = locale === "en";
    return (
      <AiPromptComposer
        value={value}
        onChange={onChange}
        placeholder={en ? "Write your answer…" : "Scrivi la tua risposta…"}
        ariaLabel={questionWording(question, locale).text}
        submitLabel={en ? "Answer ready" : "Risposta pronta"}
        modeLabel={en ? "Answer" : "Risposta"}
      />
    );
  }
  return <><input className="qa-input" type="text" list={options.length ? `qa-options-${question.id}` : undefined} value={value} onChange={(event) => onChange(event.target.value)} placeholder="Scrivi o scegli una risposta…" aria-label={questionWording(question, locale).text} />{options.length ? <datalist id={`qa-options-${question.id}`}>{options.map((option) => <option key={option} value={option} label={displayOption(option, locale)} />)}</datalist> : null}</>;
}

export function QuestionsView() {
  const [applicationScope, setApplicationScope] = useState<string | null>(null);
  const [scopeMissing, setScopeMissing] = useState(false);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [waiting, setWaiting] = useState(0);
  const [continuations, setContinuations] = useState<Continuation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveInFlight = useRef(false);
  const [view, setView] = useState<View>("pending");
  const [focusId, setFocusId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [blockedExpanded, setBlockedExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState("");
  const [locale, setLocale] = useState("it");
  const [drafting, setDrafting] = useState(false);

  async function load() {
    setLoadError(false);
    const applicationId = new URLSearchParams(window.location.search).get("applicationId");
    setApplicationScope(applicationId);
    setScopeMissing(false);
    const endpoint = applicationId === null ? "/api/questions" : `/api/questions?${new URLSearchParams({ applicationId })}`;
    const response = await fetch(endpoint, { cache: "no-store" });
    if (applicationId && response.status === 404) {
      setQuestions([]);
      setContinuations([]);
      setValues({});
      setWaiting(0);
      setScopeMissing(true);
      return;
    }
    if (!response.ok) throw new Error("Impossibile caricare le domande.");
    const data: { questions?: Question[]; continuations?: Continuation[]; waitingApplications?: number; locale?: string } = await response.json();
    const rows = data.questions ?? [];
    setQuestions(rows);
    setContinuations(data.continuations ?? []);
    setValues(Object.fromEntries(rows.map((question) => [question.id, question.answer || question.suggestion || ""])));
    setWaiting(data.waitingApplications ?? 0);
    setLocale(data.locale === "en" ? "en" : "it");
    if (rows.length && rows.every((question) => question.answer.trim() || question.suggestion) && rows.some(needsReview)) {
      setView((current) => current === "pending" ? "review" : current);
    }
  }
  async function retryLoad() {
    setLoading(true);
    try { await load(); } catch { setLoadError(true); } finally { setLoading(false); }
  }
  useEffect(() => { void retryLoad(); }, []);

  const pending = useMemo(() => questions.filter((question) => !question.answer.trim() && !question.suggestion).sort((a, b) => b.applications.length - a.applications.length), [questions]);
  const review = useMemo(() => questions.filter(needsReview), [questions]);
  const cvSuggestions = review.filter((question) => question.suggestionSource === "cv" && question.suggestion && !question.answer.trim());
  const completed = useMemo(() => questions.filter((question) => question.answer.trim() && ["user", "cv"].includes(question.source)), [questions]);
  const activeList = view === "review" ? review : view === "completed" ? completed : pending;
  const filtered = activeList.filter((question) => `${question.label} ${categoryFor(question.label).label} ${question.applications.map((app) => app.company).join(" ")}`.toLocaleLowerCase("it-IT").includes(query.toLocaleLowerCase("it-IT")));
  const pageCount = Math.max(1, Math.ceil(filtered.length / QUESTIONS_PER_PAGE));
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * QUESTIONS_PER_PAGE;
  const pageQuestions = filtered.slice(pageStart, pageStart + QUESTIONS_PER_PAGE);
  useEffect(() => { if (page !== currentPage) setPage(currentPage); }, [page, currentPage]);
  const focused = questions.find((question) => question.id === focusId) ?? pending[0] ?? null;
  const focusedIndex = focused ? pending.findIndex((question) => question.id === focused.id) : -1;
  const total = questions.length;
  const answeredCount = questions.filter((question) => question.answer.trim()).length;
  const progress = total ? Math.round(answeredCount / total * 100) : 100;

  async function save(selected: Question[]) {
    if (saveInFlight.current) return false;
    const selectedAnswers = selected.map((question) => ({ id: question.id, applicationId: question.applicationId, fingerprint: question.fingerprint, answer: (values[question.id] ?? "").trim() })).filter((item) => item.answer);
    const answers = selectedAnswers.map(({ applicationId, fingerprint, answer }) => ({ applicationId, fingerprint, answer }));
    if (!answers.length) { setNotice("Seleziona o scrivi una risposta prima di salvare."); return false; }
    saveInFlight.current = true; setSaving(true); setNotice("");
    try {
      const response = await fetch("/api/questions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers }) });
      if (!response.ok) throw new Error(response.status === 409 ? "Il form o le risposte sono cambiati. Ricarica le domande prima di riprovare." : "Risposta non salvata. Controlla la candidatura e le opzioni del form.");
      const result: { requeued?: number; remainingApplications?: number; saved?: number } = await response.json();
      // Aggiorna subito la UI con il valore che il server ha appena confermato.
      // Evita che una GET ancora in propagazione faccia sembrare la risposta
      // non salvata, soprattutto sui form sì/no.
      const savedByKey = new Map(selectedAnswers.map((answer) => [answer.id, answer.answer]));
      setQuestions((current) => current.map((question) => {
        const answer = savedByKey.get(question.id);
        return answer == null ? question : { ...question, answer, source: "user" };
      }));
      setWaiting((current) => Math.max(0, current - (result.requeued ?? 0)));
      if (result.requeued) {
        setNotice(`Risposte salvate. ${result.requeued} ${result.requeued === 1 ? "candidatura ripartita" : "candidature ripartite"}.`);
      } else if (result.remainingApplications) {
        setNotice(`Risposta salvata. Verifica risposte, consensi e stato delle ${result.remainingApplications} ${result.remainingApplications === 1 ? "candidatura" : "candidature"} in attesa.`);
      } else {
        setNotice("Risposta salvata. Nessuna candidatura inviata.");
      }
      await load();
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Salvataggio non riuscito. Riprova.");
      return false;
    } finally { saveInFlight.current = false; setSaving(false); }
  }

  function hasUnsavedAnswers(applicationId: string) {
    return questions.some(question => question.applicationId === applicationId
      && (values[question.id] ?? "") !== (question.answer || question.suggestion || ""));
  }
  async function confirmResume(application: Continuation) {
    if (saveInFlight.current || !application.proofDigest || hasUnsavedAnswers(application.applicationId)) return;
    saveInFlight.current = true; setSaving(true);
    try {
      const response = await fetch("/api/questions", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resumeApplications: [{ applicationId: application.applicationId, proofDigest: application.proofDigest }] }) });
      if (!response.ok) throw new Error("Conferma non riuscita. Ricarica le domande.");
      const result: { requeued?: number } = await response.json();
      setNotice(result.requeued ? "Ripresa confermata e in coda. L’invio resta soggetto ai controlli e al limite giornaliero; non è ancora avvenuto."
        : "Candidatura ancora in attesa: risposte, consenso o prova di mancato invio non sono più verificabili. Nessun nuovo invio avviato.");
      await load();
    } catch (error) { setNotice(error instanceof Error ? error.message : "Conferma non riuscita."); }
    finally { saveInFlight.current = false; setSaving(false); }
  }

  // Precompila dal CV: le domande a testo libero rimaste senza risposta vengono
  // inviate alla rotta AI, che risponde SOLO quando il CV le fonda con chiarezza.
  // Le bozze finiscono tra le risposte "da verificare" — niente viene inviato.
  const draftablePending = pending.filter((question) => (question.kind === "text" || question.kind === "textarea") && !question.suggestion && !question.answer.trim());
  async function draftFromCv() {
    if (drafting) return;
    const eligible = draftablePending.slice(0, 20);
    if (!eligible.length) { setNotice("Nessuna domanda a testo libero da precompilare."); return; }
    setDrafting(true); setNotice("");
    try {
      const response = await fetch("/api/questions/draft", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questions: eligible.map((question) => ({ applicationId: question.applicationId, fingerprint: question.fingerprint })) }) });
      if (response.status === 503) { setNotice("La precompilazione dal CV non è disponibile ora. Puoi rispondere manualmente."); return; }
      if (!response.ok) throw new Error();
      const data: { drafts?: Array<{ applicationId: string; fingerprint: string; answer: string; basis: string }> } = await response.json();
      const drafts = data.drafts ?? [];
      if (!drafts.length) { setNotice("Nessuna risposta è chiaramente desumibile dal CV: queste domande restano a te."); return; }
      const byId = new Map(drafts.map((draft) => [`${draft.applicationId}:${draft.fingerprint}`, draft]));
      setQuestions((current) => current.map((question) => {
        const draft = byId.get(question.id);
        return draft ? { ...question, suggestion: draft.answer, suggestionSource: "cv_ai", suggestionBasis: draft.basis } : question;
      }));
      setValues((current) => { const next = { ...current }; for (const draft of drafts) next[`${draft.applicationId}:${draft.fingerprint}`] = draft.answer; return next; });
      const stayed = eligible.length - drafts.length;
      setNotice(`${drafts.length} ${drafts.length === 1 ? "risposta precompilata" : "risposte precompilate"} dal CV. Verificale prima di confermare${stayed > 0 ? `; ${stayed} ${stayed === 1 ? "domanda resta a te" : "domande restano a te"}` : ""}.`);
      setView("review"); setPage(1); setExpandedId(null);
    } catch { setNotice("Precompilazione non riuscita. Riprova o rispondi manualmente."); }
    finally { setDrafting(false); }
  }

  async function saveAndNext() {
    if (!focused) return;
    const next = pending.find((question) => question.id !== focused.id);
    if (await save([focused])) { if (next) setFocusId(next.id); else { setFocusId(null); setView("pending"); } }
  }

  return <>
    <AppTopbar title="Domande" breadcrumb="Lavoro" />
    <main className="qa-page">
      <header className="qa-header pm-page-head">
        <div><h1>{view === "focus" ? "Una risposta alla volta" : view === "review" ? "Verifica le tue risposte" : "Domande per le candidature"}</h1></div>
        {applicationScope && <a className="qa-waiting" href="/questions">Tutte le domande<ChevronRight size={15} aria-hidden /></a>}
        {!applicationScope && waiting > 0 && <Link className="qa-waiting" href="/applications" data-metric="needs-answers"><BriefcaseBusiness size={15} aria-hidden />{waiting} {waiting === 1 ? "candidatura in attesa" : "candidature in attesa"}<ChevronRight size={15} aria-hidden /></Link>}
      </header>

      {notice && <div className="qa-notice" role="status">{notice}<button type="button" onClick={() => setNotice("")} aria-label="Chiudi avviso">×</button></div>}
      {!loading && (() => {
        // Every non-resumable continuation carries a guidance (see
        // continuationGuidance), so group on canResume alone. Two or more
        // blocked applications collapse into one expandable card; a single
        // one keeps its own notice with its own guidance text.
        const blocked = continuations.filter(app => !app.canResume);
        const resumable = continuations.filter(app => app.canResume);
        const grouped = blocked.length >= 2;
        // Reasons can differ (e.g. different ineligibility codes) while the user-facing guidance is identical.
        const sameReason = grouped && blocked.every(app => app.guidance?.detail === blocked[0].guidance?.detail);
        const single = (application: Continuation) => (
          <div className="qa-notice qa-continuation-notice" key={application.applicationId}>
            <span><strong>{application.company} · {application.title}</strong><br />{application.canResume
              ? hasUnsavedAnswers(application.applicationId) ? "Salva le risposte modificate prima di confermare la ripresa." : "Le risposte sono disponibili e la pausa prima dell’invio è verificata. Conferma per rimettere questa candidatura in coda."
              : application.guidance ? application.guidance.detail
              : application.reason === "answers_incomplete" ? "Completa o chiarisci le risposte prima di confermare la ripresa."
              : "Risposte salvabili. Ripresa bloccata: manca una prova verificabile della pausa prima dell’invio oppure la candidatura non è idonea. Non verrà ritentata automaticamente."}</span>
            {!application.canResume && application.guidance?.href && <Link className="underline" href={application.guidance.href}>{application.guidance.label}</Link>}
            {application.canResume && <button type="button" disabled={saving || hasUnsavedAnswers(application.applicationId)} onClick={() => void confirmResume(application)} title="Confermando le risposte autorizzi l’invio di questa sola candidatura">Conferma risposte e autorizza l’invio di questa candidatura</button>}
          </div>
        );
        return <>
          {grouped ? (
            <section className="qa-notice qa-continuation-notice qa-blocked-group" aria-labelledby="qa-blocked-title">
              <span>
                <strong id="qa-blocked-title">{blocked.length} candidature con ripresa bloccata</strong><br />
                {sameReason && blocked[0].guidance ? blocked[0].guidance.detail : "Queste candidature non possono riprendere automaticamente. Apri ognuna per vedere cosa serve."}
              </span>
              <button type="button" className="qa-blocked-toggle" aria-expanded={blockedExpanded} aria-controls="qa-blocked-list" onClick={() => setBlockedExpanded(value => !value)}>
                {blockedExpanded ? "Nascondi" : `Mostra (${blocked.length})`}
                <ChevronDown size={14} aria-hidden className={blockedExpanded ? "is-open" : undefined} />
              </button>
              {blockedExpanded && (
                <ul id="qa-blocked-list" className="qa-blocked-list">
                  {blocked.map(app => (
                    <li key={app.applicationId}>
                      <Link href={app.guidance?.href ?? `/applications?id=${encodeURIComponent(app.applicationId)}&includeAll=1`}>
                        <CompanyLogo company={app.company} color={companyColor(app.company)} size={28} rounded={6} />
                        <span><strong>{app.company}</strong><small>{app.title}{!sameReason && app.guidance ? ` · ${app.guidance.label}` : ""}</small></span>
                        <ChevronRight size={15} aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : blocked.map(single)}
          {resumable.map(single)}
        </>;
      })()}
      {loading ? <div className="qa-empty" role="status">Caricamento delle domande…</div> : loadError ? <div className="qa-empty" role="alert"><h2>Impossibile caricare le domande</h2><p>Le risposte salvate restano disponibili. Riprova a caricare la sezione.</p><button type="button" className="qa-primary" onClick={() => void retryLoad()}>Riprova</button></div> : scopeMissing ? <section className="pm-card"><EmptyState icon={FileQuestion} title="Domande non disponibili" text="Questa candidatura non ha più domande in attesa oppure non è disponibile nel tuo account." /></section> : total === 0 ? <section className="pm-card"><EmptyState icon={CircleCheck} title="Nessuna domanda in sospeso" text="Quando un form di candidatura chiede qualcosa a cui solo tu puoi rispondere, la domanda compare qui." cta={{ href: "/applications", label: "Vai alle candidature" }} /></section> : <>
        {view === "focus" && focused ? <div className="qa-focus-layout">
          <section className="qa-focus-main">
            <button className="qa-back" type="button" onClick={() => setView("pending")}><ArrowLeft size={16} aria-hidden /> Tutte le domande</button>
            <div className="qa-impact"><Zap size={22} aria-hidden /><span>Questa risposta è richiesta da <strong>{focused.applications.length} {focused.applications.length === 1 ? "candidatura" : "candidature"}</strong></span></div>
            <div className="qa-progress-label"><span>{categoryFor(focused.label).label} · {focusedIndex + 1} di {pending.length}</span><strong>{progress}% completato</strong></div>
            <div className="qa-progress"><span style={{ width: `${progress}%` }} /></div>
            <h2 title={focused.label}>{questionWording(focused, locale).text}</h2>
            <p className="qa-private">Solo per {focused.applications[0]?.company ?? "questa azienda"} · {focused.applications[0]?.title ?? "questa candidatura"}. Verifica il testo originale del form prima di confermare.</p>
            <AnswerField question={focused} locale={locale} value={values[focused.id] ?? ""} onChange={(value) => setValues((current) => ({ ...current, [focused.id]: value }))} />
            <div className="qa-focus-actions"><button type="button" className="qa-secondary" onClick={() => setView("pending")}>Continua più tardi</button><button type="button" className="qa-primary" disabled={saving} onClick={() => void saveAndNext()}>{saving ? "Salvataggio…" : "Salva e continua"}<ArrowRight size={16} aria-hidden /></button></div>
          </section>
          <aside className="qa-focus-aside"><div className="qa-aside-heading"><FileQuestion size={20} aria-hidden /><h3>Dove verrà usata</h3></div><p>Questa risposta verrà usata esclusivamente nel form della candidatura indicata, con il testo e le opzioni mostrati qui.</p>{focused.applications.length ? <div className="qa-related">{focused.applications.slice(0, 4).map((app) => <Link href={`/applications?id=${app.id}`} key={app.id}><CompanyLogo company={app.company} color={companyColor(app.company)} size={38} rounded={9} /><span><strong>{app.company}</strong><small>{applicationLabel(app)}</small></span><ChevronRight size={15} aria-hidden /></Link>)}{focused.applications.length > 4 && <small>e altre {focused.applications.length - 4}</small>}</div> : <p>Nessuna candidatura attualmente in attesa di questa domanda.</p>}<div className="qa-private"><ShieldCheck size={20} aria-hidden /><div><strong>La risposta resta in questa candidatura</strong><p>Non autorizza dichiarazioni o accordi per altre aziende. Non è pubblica.</p></div></div></aside>
        </div> : <div className="qa-layout">
          <section className="qa-main">
            <div className="qa-overview"><div><strong>{answeredCount} di {total}</strong> risposte disponibili</div><span>{progress}%</span><div className="qa-progress"><span style={{ width: `${progress}%` }} /></div></div>
            <div className="qa-toolbar"><nav className="qa-tabs" aria-label="Stato domande">{([["pending", "Da rispondere", pending.length], ["review", "Da verificare", review.length], ["completed", "Completate", completed.length]] as const).map(([key, label, count]) => <button type="button" key={key} className={view === key ? "is-active" : ""} onClick={() => { setView(key); setExpandedId(null); setPage(1); }} aria-pressed={view === key}>{label}<span>{count}</span></button>)}</nav><label className="qa-search"><Search size={16} aria-hidden /><span className="sr-only">Cerca domande</span><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Cerca domande o aziende" /></label></div>
            {view === "pending" && draftablePending.length > 0 && <div className="qa-batch qa-autofill">
              <div><strong>Precompila dal tuo CV <Sparkles size={15} aria-hidden /></strong><span>Prepariamo una bozza solo per le domande a cui il tuo CV risponde con chiarezza. Le altre restano a te — e niente viene inviato.</span></div>
              <button type="button" className="qa-primary" disabled={drafting} onClick={() => void draftFromCv()}>{drafting ? "Precompilazione…" : "Precompila dal CV"}<Sparkles size={15} aria-hidden /></button>
            </div>}
            {pageCount > 1 && <nav className="qa-pagination" aria-label="Pagine delle domande">
              <span aria-live="polite">{pageStart + 1}–{Math.min(pageStart + QUESTIONS_PER_PAGE, filtered.length)} di {filtered.length} domande</span>
              <div>
                <button type="button" className="qa-secondary" aria-label="Pagina precedente" disabled={currentPage === 1}
                  onClick={() => { setPage(currentPage - 1); setExpandedId(null); }}><ArrowLeft size={15} aria-hidden /></button>
                <span>Pagina {currentPage} di {pageCount}</span>
                <button type="button" className="qa-secondary" aria-label="Pagina successiva" disabled={currentPage === pageCount}
                  onClick={() => { setPage(currentPage + 1); setExpandedId(null); }}><ArrowRight size={15} aria-hidden /></button>
              </div>
            </nav>}
            <div className="qa-list">{pageQuestions.length ? pageQuestions.map((question, index) => {
              const expanded = expandedId === question.id;
              const wording = questionWording(question, locale);
              return <article className={`qa-row ${expanded ? "is-expanded" : ""}`} key={question.id}><button type="button" className="qa-row-head" onClick={() => setExpandedId(expanded ? null : question.id)} aria-expanded={expanded}><span className="qa-number">{pageStart + index + 1}</span><span className="qa-question" title={wording.translated ? question.label : undefined}>{wording.text}<small>Solo per {question.applications[0]?.company ?? "questa azienda"} · {question.applications[0]?.title ?? "questa candidatura"} <span className="qa-row-category">· {categoryFor(question.label).label}{question.applications.length ? ` · ${question.applications.length} in attesa` : ""}</span></small>{question.conflict && !question.answer && <small>Dati discordanti: verifica e conferma il valore corretto per questa candidatura.</small>}{question.suggestion && !question.answer ? <small>{suggestionLabel(question)}: {displayOption(question.suggestion, optionLanguage(question, locale))}</small> : question.answer && <small>{question.source === "cv" ? "Dal tuo CV · " : ""}{displayOption(question.answer, optionLanguage(question, locale))}</small>}</span><ChevronDown size={16} aria-hidden /></button>{expanded && <div className="qa-row-body">{question.applications.length > 0 && <div className="qa-context"><span>Solo per questa candidatura</span><div>{question.applications.slice(0, 3).map((app) => <Link href={`/applications?id=${app.id}`} key={app.id}><strong>{app.company}</strong><small>{applicationLabel(app)}</small>{view === "review" && applicationDescription(app) && <em>{applicationDescription(app)}</em>}</Link>)}{question.applications.length > 3 && <small>e altre {question.applications.length - 3}</small>}</div></div>}{question.suggestionSource === "cv_ai" && question.suggestionBasis && <div className="qa-ai-note"><Sparkles size={15} aria-hidden /><span><strong>Bozza dal tuo CV.</strong> {question.suggestionBasis} · Verifica e modifica prima di confermare.</span></div>}<AnswerField question={question} locale={locale} value={values[question.id] ?? ""} onChange={(value) => setValues((current) => ({ ...current, [question.id]: value }))} /><div className="qa-row-actions">{view === "pending" && <button type="button" className="qa-secondary" onClick={() => { setFocusId(question.id); setView("focus"); }}>Apri a schermo intero</button>}<button type="button" className="qa-primary" disabled={saving} onClick={() => void save([question])}>{saving ? "Salvataggio…" : view === "review" ? "Conferma risposta" : "Salva risposta"}<ArrowRight size={15} aria-hidden /></button></div></div>}</article>;
            }) : <div className="qa-list-empty">{query ? "Nessuna domanda corrisponde alla ricerca." : view === "pending" ? "Hai risposto a tutte le domande in sospeso." : view === "review" ? "Nessuna risposta da verificare." : "Nessuna risposta completata."}</div>}</div>
            {view === "review" && cvSuggestions.length > 0 && <div className="qa-batch"><div><strong>{cvSuggestions.length} {cvSuggestions.length === 1 ? "risposta trovata" : "risposte trovate"} nel CV</strong><span>Controllale prima di usarle nelle candidature.</span></div><button type="button" className="qa-primary" disabled={saving} onClick={() => void save(cvSuggestions)}>{saving ? "Salvataggio…" : "Conferma quelle dal CV"}<ArrowRight size={15} aria-hidden /></button></div>}
            {pending.length > 0 && view === "pending" && <button type="button" className="qa-start" onClick={() => { setFocusId(pending[0].id); setView("focus"); }}>Rispondi una domanda alla volta <ArrowRight size={16} aria-hidden /></button>}
            <div className="qa-list-notes">
              <div className="qa-privacy"><LockKeyhole size={15} aria-hidden /> Le risposte valgono solo per questa candidatura. Salvare non avvia l’invio.</div>
              <dl className="qa-category-inline" aria-label="Risposte per categoria">{categories.map((category) => {
                const rows = questions.filter((question) => categoryFor(question.label).key === category.key);
                if (!rows.length) return null;
                return <div key={category.key}><dt>{category.label}</dt><dd>{rows.filter((question) => Boolean(question.answer.trim())).length}/{rows.length}</dd></div>;
              })}</dl>
            </div>
          </section>
        </div>}
      </>}
    </main>
  </>;
}
