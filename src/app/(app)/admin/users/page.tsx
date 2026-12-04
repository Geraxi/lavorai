import { autoApplySelectionIssues, AUTO_APPLY_SELECTION_LABELS, AUTO_APPLY_SELECTION_WHERE, currentPaidPlanWhere, isCurrentPaidPlan, storedProfileHasMatcherContent, type AutoApplySelectionAccount } from "@/lib/auto-apply-selection";
import { adminBillingReadiness, type BillingReadinessUser } from "@/lib/admin-billing-readiness";
import { AdminRepairApplications } from "@/components/admin-repair-applications";
import { HScroll } from "@/components/h-scroll";
import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { isAdmin, isTestAccount } from "@/lib/admin";
import { getCurrentUser } from "@/lib/session";
import { notFound } from "next/navigation";
import { UserActions } from "./_user-actions";
import { PageTitle, KpiTrendCard, TierChip, compactNumber } from "../_ui";
import { Users, CheckCircle2, Activity, UserPlus, Search, MoreVertical, Copy, Mail, RotateCcw, Ban, Trash2, Download, X } from "lucide-react";

export const metadata: Metadata = { title: "Admin · Utenti", robots: { index: false } };
export const dynamic = "force-dynamic";

const DAYS = 14;
const H = 3600_000;
const PAGE = 50;

interface PageProps {
  searchParams?: Promise<{ includeTest?: string; sel?: string; p?: string; plan?: string; tab?: string; verified?: string; cv?: string; onboarded?: string; apps?: string; checkout?: string }>;
}

/**
 * /admin/users — viewport-fisso: header · 4 KPI · [tabella | pannello dettaglio].
 * Selezione via ?sel=<id>, paginazione via ?p=<n> (server-side, niente JS).
 */
export default async function AdminUsersPage({ searchParams }: PageProps) {
  const admin = await getCurrentUser();
  if (!isAdmin(admin?.email)) notFound();
  const sp = (await searchParams) ?? {};
  const includeTest = sp.includeTest === "1";
  // Filtro piano: paying (addebito completato) | pro | pro_plus | free |
  // unpaid (trialing, past_due, cancellato o tier Pro senza pagamento).
  const plan = sp.plan ?? "";
  const verifiedOnly = sp.verified === "yes";
  const cvOnly = sp.cv === "yes";
  const onboardedOnly = sp.onboarded === "yes";
  const appsAtLeast = Math.max(0, Number(sp.apps ?? 0) || 0);
  const checkoutOnly = sp.checkout === "started";
  const page = Math.max(1, Number(sp.p ?? 1) || 1);
  const now = Date.now();
  const billingAsOf = new Date(now);
  const since = (h: number) => new Date(now - h * H);

  const userSelect = {
    id: true, email: true, name: true, tier: true, emailVerified: true, onboardedAt: true, createdAt: true, lastLoginAt: true,
    subscriptionStatus: true, currentPeriodEnd: true, stripeCustomerId: true, stripeSubscriptionId: true, stripePriceId: true, suspendedAt: true,
    seniority: true, englishLevel: true, noticePeriod: true, privacyConsentAt: true,
    referralCode: true, referredById: true, signupReferrer: true, signupUtmSource: true,
    preferences: { select: { autoApplyMode: true, dailyCap: true, matchMin: true, rolesJson: true, locationsJson: true, sourcesJson: true } },
    cvProfile: { select: { id: true } },
    _count: { select: { applications: true, cvDocuments: true } },
  } as const;
  const [recentUsers, paidAccounts] = await Promise.all([
    prisma.user.findMany({ orderBy: { createdAt: "desc" }, take: 500, select: userSelect }),
    // Do not lose older paying customers when the general admin window fills up.
    prisma.user.findMany({
      where: currentPaidPlanWhere(billingAsOf),
      orderBy: { createdAt: "desc" },
      select: userSelect,
    }),
  ]);
  const recentIds = new Set(recentUsers.map((u) => u.id));
  const raw = [...recentUsers, ...paidAccounts.filter((u) => !recentIds.has(u.id))];
  const checkoutUserIds = checkoutOnly
    ? new Set((await prisma.conversionEvent.findMany({ where: { name: "checkout_started", userId: { not: null } }, select: { userId: true } })).map((event) => event.userId).filter(Boolean) as string[])
    : null;
  const base = (includeTest ? raw : raw.filter((u) => !isTestAccount(u.email))).filter((u) => !checkoutUserIds || checkoutUserIds.has(u.id));
  const paid = (u: (typeof raw)[number]) => isCurrentPaidPlan(u, billingAsOf);
  const hasLiveSubscription = (u: { subscriptionStatus: string | null }) => u.subscriptionStatus === "active" || u.subscriptionStatus === "trialing";
  const isPro = (u: { tier: string }) => u.tier === "pro" || u.tier === "pro_plus";
  const planUsers = plan === "paying" ? base.filter((u) => isPro(u) && paid(u))
    : plan === "unpaid" ? base.filter((u) => isPro(u) && !paid(u))
    : plan === "pro" || plan === "pro_plus" || plan === "free" ? base.filter((u) => u.tier === plan)
    : base;
  const users = planUsers.filter((u) =>
    (!verifiedOnly || Boolean(u.emailVerified)) &&
    (!cvOnly || Boolean(u.cvProfile) || u._count.cvDocuments > 0) &&
    (!onboardedOnly || Boolean(u.onboardedAt)) &&
    (appsAtLeast === 0 || u._count.applications >= appsAtLeast),
  );
  const paying = base.filter(paid);
  const payingCount = paying.length;
  const paidSelectedCount = plan === "paying" && payingCount > 0
    ? await prisma.user.count({
        where: { AND: [AUTO_APPLY_SELECTION_WHERE, currentPaidPlanWhere(billingAsOf), { id: { in: paying.map((u) => u.id) } }] },
      })
    : 0;
  const unpaidProCount = base.filter((u) => isPro(u) && !paid(u)).length;

  const total = users.length;
  const verified = users.filter((u) => !!u.emailVerified).length;
  const active = users.filter((u) => u.lastLoginAt && u.lastLoginAt >= since(24 * 30)).length;
  const new7 = users.filter((u) => u.createdAt >= since(24 * 7)).length;
  const prev7 = users.filter((u) => u.createdAt >= since(24 * 14) && u.createdAt < since(24 * 7)).length;

  const dayKeys: string[] = [];
  const ds = new Date();
  ds.setHours(0, 0, 0, 0);
  for (let i = DAYS - 1; i >= 0; i--) {
    const d = new Date(ds);
    d.setDate(d.getDate() - i);
    dayKeys.push(d.toISOString().slice(0, 10));
  }
  const bucket = (dates: Date[]) => {
    const m = new Map(dayKeys.map((k) => [k, 0]));
    for (const dt of dates) {
      const k = new Date(dt).toISOString().slice(0, 10);
      if (m.has(k)) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return dayKeys.map((k) => m.get(k) ?? 0);
  };
  const newSeries = bucket(users.map((u) => u.createdAt));
  const cumSeries = newSeries.map((_, i) => total - newSeries.slice(i + 1).reduce((s, v) => s + v, 0));
  const dPct = (c: number, p: number) => (p === 0 ? (c > 0 ? 100 : 0) : ((c - p) / p) * 100);

  const totalPages = Math.max(1, Math.ceil(total / PAGE));
  const pageUsers = users.slice((page - 1) * PAGE, page * PAGE);
  const selected = users.find((u) => u.id === sp.sel) ?? pageUsers[0] ?? null;
  // Ultime candidature dell'utente selezionato, con il motivo reale di
  // fallimento (adapterFailure in canaryLog vince sul messaggio generico).
  const tab = sp.tab === "apps" || sp.tab === "log" ? sp.tab : "overview";
  // Read only the four fields used by matching, for the selected account.
  // Never send the field values to the client or write them to a log.
  const matcherProfile = selected?.cvProfile && tab === "overview"
    ? await prisma.cVProfile.findUnique({
        where: { userId: selected.id },
        select: { title: true, summary: true, skillsJson: true, experiencesJson: true },
      })
    : null;
  const matcherProfileHasContent = matcherProfile ? storedProfileHasMatcherContent(matcherProfile) : undefined;
  const selectedApps = selected
    ? await prisma.application.findMany({
        where: { userId: selected.id },
        orderBy: { createdAt: "desc" },
        take: tab === "apps" ? 100 : 8,
        select: { id: true, createdAt: true, status: true, submittedVia: true, submitConfirmation: true, errorMessage: true, canaryLog: true, job: { select: { title: true, company: true, source: true, url: true } } },
      })
    : [];
  const selectedApplicationStatuses = selected
    ? await prisma.application.groupBy({
        by: ["status"],
        where: { userId: selected.id },
        _count: { _all: true },
      })
    : [];
  const selectedLog = selected && tab === "log"
    ? await Promise.all([
        prisma.emailLog.findMany({ where: { to: { equals: selected.email, mode: "insensitive" } }, orderBy: { createdAt: "desc" }, take: 40, select: { kind: true, createdAt: true } }),
        prisma.subscriptionEvent.findMany({ where: { userId: selected.id }, orderBy: { createdAt: "desc" }, take: 20, select: { action: true, reason: true, createdAt: true } }).catch(() => []),
      ]).then(([emails, events]) =>
        [
          ...emails.map((e) => ({ at: e.createdAt, what: `Email · ${e.kind}` })),
          ...events.map((e) => ({ at: e.createdAt, what: `Abbonamento · ${e.action}${e.reason ? ` (${e.reason})` : ""}` })),
        ].sort((a, b) => b.at.getTime() - a.at.getTime()),
      )
    : [];
  const failReason = (a: { errorMessage: string | null; canaryLog: string | null }): string | null => {
    try {
      const j = a.canaryLog ? (JSON.parse(a.canaryLog) as { adapterFailure?: string; error?: string }) : null;
      if (j?.adapterFailure) return `${j.adapterFailure}: ${j.error ?? ""}`.trim();
    } catch { /* non json */ }
    return a.errorMessage;
  };
  const qs = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    if (includeTest) p.set("includeTest", "1");
    if (plan) p.set("plan", plan);
    if (page > 1) p.set("p", String(page));
    for (const [k, v] of Object.entries(extra)) v == null ? p.delete(k) : p.set(k, v);
    const s = p.toString();
    return `/admin/users${s ? `?${s}` : ""}`;
  };

  return (
    <div className="adm-page">
      <PageTitle
        title={`Utenti reali (${total})`}
        sub="Gestisci gli utenti reali della piattaforma. Sono esclusi automaticamente test e account interni."
        actions={
          <>
            <Link href={qs({ includeTest: includeTest ? undefined : "1", p: undefined })} className="adm-btn">{includeTest ? "Solo reali" : "Includi test"}</Link>
          </>
        }
      />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0,1fr))", gap: 12 }}>
        <KpiTrendCard label="Utenti totali" value={total.toLocaleString("it-IT")} sub={`+${new7} nuovi negli ultimi 7 giorni`} delta={dPct(new7, prev7)} series={cumSeries} color="hsl(var(--primary))" icon={<Users size={15} />} />
        <KpiTrendCard label="Account verificati" value={verified.toLocaleString("it-IT")} sub={`${total - verified} in attesa di verifica`} deltaLabel={total > 0 ? `${((verified / total) * 100).toFixed(1)}%` : undefined} series={cumSeries.map((v) => v * (verified / Math.max(1, total)))} color="hsl(var(--primary))" icon={<CheckCircle2 size={15} />} />
        <KpiTrendCard label="Utenti attivi" value={active.toLocaleString("it-IT")} sub="login negli ultimi 30 giorni" deltaLabel={total > 0 ? `${Math.round((active / total) * 100)}%` : undefined} series={cumSeries.map((v) => v * (active / Math.max(1, total)))} color="#60a5fa" icon={<Activity size={15} />} />
        <KpiTrendCard label="Nuovi utenti" value={new7.toLocaleString("it-IT")} sub="negli ultimi 7 giorni" series={newSeries.slice(-7)} color="#22d3ee" icon={<UserPlus size={15} />} sparkKind="bars" />
      </div>

      {plan === "paying" && (
        <div className="adm-card" style={{ padding: "10px 14px", fontSize: 12.5, color: "var(--fg-muted)" }}>
          <b style={{ color: "var(--fg)" }}>{payingCount}</b> {payingCount === 1 ? "utente pagante" : "utenti paganti"} (Stripe active).
          {" "}<b>{paidSelectedCount}/{payingCount}</b> selezionabili per la ricerca programmata prima delle verifiche su CV, annunci e invio.
          {unpaidProCount > 0 && <> Altri <b style={{ color: "#fbbf24" }}>{unpaidProCount}</b> hanno un piano Pro ma nessun abbonamento pagante attuale: <Link href={qs({ plan: "unpaid", p: undefined, sel: undefined })} className="adm-link">vedili</Link>.</>}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 360px", gap: 12, minHeight: 0 }}>
        {/* Tabella */}
        <div className="adm-card" style={{ padding: "14px 16px" }}>
          <div className="adm-filterbar">
            <div style={{ position: "relative" }}>
              <Search size={13} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--fg-subtle)" }} />
              <input type="search" placeholder="Cerca utenti, email o codice…" style={{ width: "100%", padding: "8px 12px 8px 30px", borderRadius: 8, background: "var(--bg-sunken)", border: "1px solid var(--border-ds)", color: "var(--fg)", fontSize: 12.5, outline: "none" }} />
            </div>
            <HScroll className="adm-filter-pills" ariaLabel="Filtra per piano">
              {([["", "Tutti i piani"], ["paying", `Paganti (${payingCount})`], ["unpaid", `Pro senza pagamento (${unpaidProCount})`], ["free", "Free"]] as const).map(([k, l]) => (
                <Link key={k || "all"} href={qs({ plan: k || undefined, p: undefined, sel: undefined })} aria-current={plan === k ? "true" : undefined} className={`adm-pill ${plan === k ? "good" : "neutral"}`} style={{ justifyContent: "center", padding: "8px 12px", fontSize: 12, textDecoration: "none" }}>{l}</Link>
              ))}
            </HScroll>
          </div>

          <div className="adm-th" style={{ gridTemplateColumns: "20px minmax(200px,2.4fr) minmax(88px,0.9fr) 60px minmax(80px,0.8fr) 64px 60px minmax(92px,1fr) minmax(64px,0.7fr) 20px" }}>
            <Box /><div>Utente</div><div>Stato</div><div>Piano</div><div>Profilo / Billing</div><div title="Auto-apply">Auto</div><div title="Tutte le candidature: inviate, in coda, in attesa e fallite">Tot.</div><div title="Ultimo accesso">Accesso</div><div title="Sorgente">Fonte</div><div />
          </div>

          <div className="adm-card-body scroll">
            {pageUsers.length === 0 && <div style={{ padding: 20, fontSize: 12, color: "var(--fg-subtle)" }}>Nessun utente</div>}
            {pageUsers.map((u) => {
              const sel = u.id === selected?.id;
              const step = profileProgress(u);
              return (
                <Link key={u.id} href={qs({ sel: u.id })} className="adm-tr adm-users-row" style={{ gridTemplateColumns: "20px minmax(200px,2.4fr) minmax(88px,0.9fr) 60px minmax(80px,0.8fr) 64px 60px minmax(92px,1fr) minmax(64px,0.7fr) 20px", padding: "9px 6px", textDecoration: "none", color: "inherit", background: sel ? "hsl(var(--primary)/0.07)" : "transparent", borderRadius: 8, margin: "0 -6px" }}>
                  <Box />
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                    <Avatar email={u.email} name={u.name} />
                    <div style={{ minWidth: 0 }}>
                      <div className="adm-ellipsis" style={{ color: "var(--fg)", fontWeight: 500 }}>{u.email}</div>
                      <div className="adm-ellipsis" style={{ color: "var(--fg-subtle)", fontSize: 11 }}>{u.name ?? "—"}</div>
                    </div>
                  </div>
                  <span className={`adm-pill ${u.emailVerified ? "good" : "warn"}`} style={{ padding: "3px 9px", fontSize: 10.5, justifySelf: "start" }}><span className="dot" />{u.emailVerified ? "Verificata" : "In attesa"}</span>
                  <div><TierChip tier={u.tier} /></div>
                  <div style={{ display: "grid", gap: 5 }}><ProfileProgress step={step} /><BillingReadiness user={u} /></div>
                  <Toggle on={!!u.preferences && u.preferences.autoApplyMode !== "off"} />
                  <div className="adm-num" style={{ color: "var(--fg)", fontWeight: 600, textAlign: "center" }}>{u._count.applications}</div>
                  <div className="adm-num" style={{ color: "var(--fg-muted)", fontSize: 11.5, lineHeight: 1.3 }}>{fmt2(u.lastLoginAt)}</div>
                  <div className="adm-ellipsis" style={{ color: "var(--fg-muted)", fontSize: 11.5 }}>{source(u.signupReferrer, u.signupUtmSource)}</div>
                  <MoreVertical size={14} style={{ color: "var(--fg-subtle)" }} />
                </Link>
              );
            })}
          </div>

          <div className="adm-pager" style={{ paddingTop: 10, fontSize: 11.5, color: "var(--fg-subtle)", flexShrink: 0 }}>
            <span>Mostra {pageUsers.length} di {total} utenti</span>
            <div style={{ display: "flex", gap: 4 }}>
              <Link href={qs({ p: page > 2 ? String(page - 1) : undefined })} className="adm-btn sm" aria-disabled={page === 1}>‹</Link>
              {Array.from({ length: Math.min(totalPages, 5) }).map((_, i) => (
                <Link key={i} href={qs({ p: i === 0 ? undefined : String(i + 1) })} className="adm-btn sm" style={{ background: page === i + 1 ? "var(--bg-sunken)" : "transparent", borderColor: page === i + 1 ? "var(--border-ds)" : "transparent" }}>{i + 1}</Link>
              ))}
              <Link href={qs({ p: page < totalPages ? String(page + 1) : String(page) })} className="adm-btn sm">›</Link>
            </div>
          </div>
        </div>

        {/* Pannello dettaglio */}
        {selected && (
          <div className="adm-card">
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start", flexShrink: 0 }}>
              <Avatar email={selected.email} name={selected.name} size={46} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="adm-ellipsis" style={{ fontSize: 13.5, color: "var(--fg)", fontWeight: 700 }}>{selected.email}</div>
                <div style={{ fontSize: 11.5, color: "var(--fg-muted)" }}>{selected.name ?? "—"}</div>
                <span className={`adm-pill ${selected.emailVerified ? "good" : "warn"}`} style={{ marginTop: 5, padding: "3px 9px", fontSize: 10.5 }}><span className="dot" />{selected.emailVerified ? "Verificata" : "In attesa"}</span>
              </div>
              <X size={14} style={{ color: "var(--fg-subtle)" }} />
            </div>

            <HScroll className="adm-tabs" role="tablist" ariaLabel="Dettaglio utente" style={{ marginTop: 12, borderBottom: "1px solid var(--border-ds)", flexShrink: 0 }}>
              {([["overview", "Panoramica"], ["apps", `Candidature (${selected._count.applications})`], ["log", "Log"]] as const).map(([key, label]) => (
                <Link key={key} href={`/admin/users?sel=${selected.id}&tab=${key}${includeTest ? "&includeTest=1" : ""}${plan ? `&plan=${plan}` : ""}${page > 1 ? `&p=${page}` : ""}`} aria-current={tab === key ? "true" : undefined} style={{ padding: "7px 10px", fontSize: 12, fontWeight: 600, color: tab === key ? "var(--fg)" : "var(--fg-muted)", borderBottom: tab === key ? "2px solid hsl(var(--primary))" : "2px solid transparent", marginBottom: -1, textDecoration: "none" }}>{label}</Link>
              ))}
            </HScroll>

            <div className="adm-card-body scroll" style={{ gap: 0 }}>
              {tab === "overview" && (<>
              <PSection title="Informazioni account">
                <KV k="ID" v={<span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><code style={{ fontSize: 10.5, color: "var(--fg-muted)" }}>{selected.id}</code><Copy size={10} style={{ color: "var(--fg-subtle)" }} /></span>} />
                <KV k="Email" v={<span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>{selected.email}<Copy size={10} style={{ color: "var(--fg-subtle)" }} /></span>} />
                <KV k="Registrato" v={fmt2(selected.createdAt)} />
                <KV k="Verificato" v={fmt2(selected.emailVerified)} />
                <KV k="Ultimo accesso" v={fmt2(selected.lastLoginAt)} />
                <KV k="Piano" v={<span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}><TierChip tier={selected.tier} /></span>} />
                <KV k="Abbonamento" v={<span className={`adm-pill ${hasLiveSubscription(selected) ? "good" : selected.subscriptionStatus ? "warn" : "neutral"}`} style={{ padding: "2px 8px", fontSize: 10.5 }}><span className="dot" />{selected.subscriptionStatus ?? "non verificato"}</span>} />
                <KV k="Stripe" v={selected.stripeCustomerId ? <a href={`https://dashboard.stripe.com/customers/${selected.stripeCustomerId}`} target="_blank" rel="noreferrer" className="adm-link" style={{ fontSize: 11.5 }}>{selected.stripeCustomerId} ↗</a> : "—"} />
                <KV k="Sorgente" v={source(selected.signupReferrer, selected.signupUtmSource)} />
                <KV k="Codice referral" v={selected.referralCode ?? "—"} />
                <KV k="Arrivato da" v={selected.referredById ?? "—"} />
              </PSection>
              </>)}
              {tab === "log" && (
                <PSection title="Log attività">
                  {selectedLog.length === 0 ? <div style={{ fontSize: 11.5, color: "var(--fg-subtle)" }}>Nessun evento registrato.</div> : (
                    <div style={{ display: "grid", gap: 4 }}>{selectedLog.map((l, i) => (<div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 8, fontSize: 11.5, padding: "5px 8px", borderRadius: 8, background: "var(--bg-sunken)" }}><span className="adm-ellipsis" style={{ color: "var(--fg)" }}>{l.what}</span><span style={{ color: "var(--fg-subtle)", whiteSpace: "nowrap" }}>{fmt2(l.at)}</span></div>))}</div>
                  )}
                </PSection>
              )}
              {tab !== "log" && (<>
              <AdminRepairApplications key={selected.id} userId={selected.id} />
              <ApplicationStatusSummary counts={selectedApplicationStatuses} />
              <PSection title={tab === "apps" ? `Candidature (${selected._count.applications})` : `Ultime candidature (${selected._count.applications})`}>
                {selectedApps.length === 0 ? (
                  <div style={{ fontSize: 11.5, color: "var(--fg-subtle)" }}>Nessuna candidatura.</div>
                ) : (
                  <div style={{ display: "grid", gap: 6 }}>
                    {selectedApps.map((a) => {
                      const ok = a.status === "success";
                      const bad = a.status === "failed";
                      const reason = bad ? failReason(a) : a.errorMessage;
                      return (
                        <div key={a.id} style={{ display: "grid", gridTemplateColumns: "auto minmax(0,1fr) auto", gap: 8, alignItems: "start", fontSize: 11.5, padding: "6px 8px", borderRadius: 8, background: "var(--bg-sunken)" }}>
                          <span className={`adm-pill ${ok ? "good" : bad ? "bad" : "warn"}`} style={{ padding: "2px 7px", fontSize: 10, marginTop: 1 }}><span className="dot" />{ok ? (a.submitConfirmation?.startsWith("DETECTED") ? "confermata" : "inviata") : a.status.replace(/_/g, " ")}</span>
                          <div style={{ minWidth: 0 }}>
                            <div className="adm-ellipsis" style={{ color: "var(--fg)", fontWeight: 600 }}>{a.job.title} <span style={{ color: "var(--fg-muted)", fontWeight: 400 }}>· {a.job.company ?? "—"} · {a.job.source}{a.submittedVia ? ` · ${a.submittedVia}` : ""}</span></div>
                            {reason && <div style={{ color: bad ? "#f87171" : "var(--fg-muted)", fontSize: 11, lineHeight: 1.4, marginTop: 2, whiteSpace: "normal", overflowWrap: "anywhere" }}>{reason}</div>}
                          </div>
                          <span style={{ color: "var(--fg-subtle)", whiteSpace: "nowrap" }}>{fmt2(a.createdAt)}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </PSection>
              </>)}
              {tab === "overview" && (<>
              <AutoApplyReadiness user={selected} profileHasContent={matcherProfileHasContent} />
              <PSection title="Stato e attività">
                <KV k="Profilo" v={<ProfileProgress step={profileProgress(selected)} wide />} />
                <KV k="Onboarding concluso" v={selected.onboardedAt ? fmt2(selected.onboardedAt) : "Non completato"} />
                <KV k="Accesso / abbonamento" v={<BillingReadiness user={selected} />} />
                <KV k="Carta" wrap v="Non verificata separatamente qui. Controlla Stripe: i dati locali non provano l’assenza di carte." />
                <KV k="Preferenze CV" v={selected.preferences ? "Sì" : "No"} />
                <KV k="Auto-apply" v={selected.preferences ? `${selected.preferences.autoApplyMode !== "off" ? "ON" : "OFF"} · ${selected.preferences.autoApplyMode} · cap ${selected.preferences.dailyCap}/g` : "—"} />
                <KV k="Match min" v={selected.preferences ? `${selected.preferences.matchMin}%` : "—"} />
                <KV k="Ruoli" v={selected.preferences ? arr(selected.preferences.rolesJson).slice(0, 3).join(", ") || "—" : "—"} />
                <KV k="Località" v={selected.preferences ? arr(selected.preferences.locationsJson).slice(0, 3).join(", ") || "—" : "—"} />
              </PSection>
              </>)}
            </div>

            <UserActions id={selected.id} email={selected.email} suspended={!!selected.suspendedAt} />
          </div>
        )}
      </div>
    </div>
  );
}

function Box() {
  return <span style={{ width: 13, height: 13, borderRadius: 3, border: "1px solid var(--border-ds)", background: "var(--bg-sunken)", display: "inline-block" }} />;
}
function Avatar({ email, name, size = 30 }: { email: string; name?: string | null; size?: number }) {
  const ini = (name?.split(/\s+/).map((s) => s[0]).join("").slice(0, 2) || email.slice(0, 2)).toUpperCase();
  const colors = ["#3b82f6", "#8b5cf6", "#06b6d4", "#10b981", "#f59e0b", "#ec4899"];
  const h = Array.from(email).reduce((s, c) => s + c.charCodeAt(0), 0);
  const c = colors[h % colors.length];
  return <div style={{ width: size, height: size, borderRadius: 999, background: `color-mix(in srgb, ${c} 28%, transparent)`, color: "#fff", display: "grid", placeItems: "center", fontSize: size * 0.34, fontWeight: 700, flexShrink: 0 }}>{ini}</div>;
}
function ProfileProgress({ step, wide }: { step: number; wide?: boolean }) {
  return (
    <div title="Profilo: email verificata, CV e preferenze. Non misura carta, abbonamento o completamento onboarding." style={{ display: "flex", alignItems: "center", gap: 8, width: wide ? "100%" : undefined }}>
      <div style={{ flex: 1, height: 5, background: "var(--bg-sunken)", borderRadius: 3, overflow: "hidden", minWidth: 40 }}>
        <div style={{ width: `${(step / 3) * 100}%`, height: "100%", background: "hsl(var(--primary))" }} />
      </div>
      <span className="adm-num" style={{ fontSize: 11, color: "var(--fg-muted)" }}>{step}/3</span>
    </div>
  );
}
function BillingReadiness({ user }: { user: BillingReadinessUser }) {
  const state = adminBillingReadiness(user);
  return <span title={state.detail} className={`adm-pill ${state.tone}`} style={{ padding: "2px 6px", fontSize: 10 }}>{state.label}</span>;
}
function Toggle({ on }: { on: boolean }) {
  return <span className={`adm-pill ${on ? "good" : "neutral"}`} style={{ padding: "3px 9px", fontSize: 10.5, justifySelf: "start" }}><span className="dot" />{on ? "ON" : "OFF"}</span>;
}
function PSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ paddingTop: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--fg)" }}>{title}</div>
      </div>
      <div style={{ display: "grid", gap: 6 }}>{children}</div>
    </div>
  );
}
function KV({ k, v, wrap = false }: { k: string; v: React.ReactNode; wrap?: boolean }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: 8, fontSize: 11.5, alignItems: "center" }}>
      <span style={{ color: "var(--fg-subtle)" }}>{k}</span>
      <span className={wrap ? undefined : "adm-ellipsis"} style={{ color: "var(--fg)", ...(wrap ? { whiteSpace: "normal", overflowWrap: "anywhere", lineHeight: 1.5 } as const : {}) }}>{v}</span>
    </div>
  );
}
function arr(s: string | null | undefined): string[] {
  if (!s) return [];
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}
function source(ref: string | null | undefined, utm: string | null | undefined): string {
  const s = (utm || ref || "").trim();
  if (!s) return "—";
  try {
    return new URL(s).hostname.replace(/^www\./, "");
  } catch {
    return s.length > 18 ? s.slice(0, 17) + "…" : s;
  }
}
function fmt2(d: Date | null | undefined): string {
  if (!d) return "—";
  return `${d.toLocaleDateString("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "2-digit" })} ${d.toLocaleTimeString("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" })}`;
}
function profileProgress(u: { emailVerified: Date | null; preferences: { autoApplyMode: string } | null; _count: { cvDocuments: number } }): number {
  return (u.emailVerified ? 1 : 0) + (u._count.cvDocuments > 0 ? 1 : 0) + (u.preferences ? 1 : 0);
}

function ApplicationStatusSummary({ counts }: { counts: Array<{ status: string; _count: { _all: number } }> }) {
  const total = counts.reduce((sum, item) => sum + item._count._all, 0);
  if (total === 0) return null;
  return (
    <PSection title="Stato candidature">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
        {counts.sort((a, b) => b._count._all - a._count._all).map((item) => (
          <span key={item.status} className={`adm-pill ${applicationTone(item.status)}`} style={{ padding: "3px 8px", fontSize: 10.5 }}>
            <span className="dot" />{applicationLabel(item.status)}: {item._count._all}
          </span>
        ))}
      </div>
      <div style={{ color: "var(--fg-subtle)", fontSize: 11, lineHeight: 1.45 }}>Totale: {total}. Include candidature inviate, in preparazione, in attesa di dati o consenso e fallite.</div>
    </PSection>
  );
}

function AutoApplyReadiness({ user, profileHasContent }: { user: AutoApplySelectionAccount & { privacyConsentAt: Date | null }; profileHasContent?: boolean }) {
  const issues = autoApplySelectionIssues(user, profileHasContent);
  const text = issues.length
    ? issues.map((issue) => AUTO_APPLY_SELECTION_LABELS[issue]).join(" · ")
    : user.preferences?.autoApplyMode === "hybrid"
      ? "Ricerca ibrida: serve conferma per ogni candidatura."
      : !user.privacyConsentAt
        ? "Ricerca automatica: invio bloccato finché manca il consenso privacy."
        : "Prerequisiti di selezione presenti. Annunci, quota e canale di invio vanno ancora verificati.";
  const tone = issues.includes("suspended") ? "bad"
    : issues.includes("mode") ? "neutral"
      : issues.length || !user.privacyConsentAt ? "warn" : "neutral";
  return (
    <PSection title="Prontezza auto-apply">
      <span className={`adm-pill ${tone}`} style={{ width: "fit-content", maxWidth: "100%", whiteSpace: "normal", lineHeight: 1.5, padding: "4px 8px", fontSize: 10.5 }}><span className="dot" />{text}</span>
    </PSection>
  );
}

function applicationLabel(status: string): string {
  return ({ success: "inviate", processing: "in invio", preparing: "in preparazione", queued: "in coda", pending_consent: "attesa consenso", needs_answers: "servono risposte", draft: "da inviare", failed: "fallite" } as Record<string, string>)[status] ?? status.replace(/_/g, " ");
}

function applicationTone(status: string): "good" | "bad" | "warn" | "neutral" {
  if (status === "success") return "good";
  if (status === "failed") return "bad";
  if (status === "queued" || status === "draft") return "neutral";
  return "warn";
}
