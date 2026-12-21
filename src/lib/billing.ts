/**
 * Subscription tier definitions + entitlements.
 * Singolo source of truth — UI, paywall middleware, e Stripe pricing
 * leggono da qui.
 */

export type Tier = "free" | "pro" | "pro_plus";

export interface TierConfig {
  id: Tier;
  name: string;
  price: number; // EUR
  priceDisplay: string;
  priceSuffix: string;
  tagline: string;

  // Limits
  monthlyApplications: number | "unlimited";
  portals: number | "all";
  coverLetter: "none" | "basic" | "advanced";
  analytics: "none" | "basic" | "advanced";
  prioritySupport: boolean;

  // Premium feature gates (true = incluso nel tier)
  /** Modulo Founder Coach (Opportunity Analyzer + Equity + Vocab + ...) */
  hasFounderCoach: boolean;
  /** Interview Copilot live (teleprompter + Whisper + auto-question detect) */
  hasInterviewCopilot: boolean;

  // Features (per landing bullet list, in ordine)
  features: string[];

  // Stripe price ID (set via env in prod)
  stripePriceIdEnv: string | null;

  // CTA copy
  cta: string;
  highlight?: boolean;
  badge?: string;
}

export const TIERS: Record<Tier, TierConfig> = {
  free: {
    id: "free",
    name: "Free",
    price: 0,
    priceDisplay: "€0",
    priceSuffix: "",
    tagline: "7 giorni di Pro dalla registrazione, fino a 5 candidature al giorno. Carta richiesta. Rinnovo al termine salvo disdetta.",
    monthlyApplications: 0,
    portals: 0,
    coverLetter: "basic",
    analytics: "none",
    prioritySupport: false,
    hasFounderCoach: false,
    hasInterviewCopilot: false,
    features: [
      "La prova parte dalla registrazione",
      "Fino a 5 candidature al giorno durante la prova",
      "Offerte compatibili durante la prova",
      "Risposte dei recruiter nella Inbox",
      "Analisi ATS del CV",
      "Dopo la prova: 5 candidature gratuite ogni 7 giorni",
    ],
    stripePriceIdEnv: null,
    cta: "Prova Pro 7 giorni gratis",
  },
  pro: {
    id: "pro",
    name: "Pro",
    price: 29.99,
    priceDisplay: "€29.99",
    priceSuffix: "/ mese",
    tagline: "50 candidature al mese con CV e lettera su misura.",
    monthlyApplications: 50,
    portals: 1,
    coverLetter: "basic",
    analytics: "basic",
    prioritySupport: false,
    hasFounderCoach: false,
    hasInterviewCopilot: false,
    features: [
      "50 candidature al mese",
      "Invio su tua conferma, o automatico se lo attivi, sugli ATS pubblici supportati (Greenhouse, Lever, Ashby, Workable e altri)",
      "CV optimization AI",
      "Cover letter AI",
      "Formato DOCX",
      "Analytics base",
      "Supporto via email",
    ],
    stripePriceIdEnv: "STRIPE_PRICE_ID_PRO",
    cta: "Attiva il piano",
  },
  pro_plus: {
    id: "pro_plus",
    name: "Pro+",
    price: 49.99,
    priceDisplay: "€49.99",
    priceSuffix: "/ mese",
    tagline: "Candidature senza limite, tutti i portali supportati e Founder Coach. Disdici quando vuoi.",
    monthlyApplications: "unlimited",
    portals: "all",
    coverLetter: "advanced",
    analytics: "advanced",
    prioritySupport: true,
    hasFounderCoach: true,
    hasInterviewCopilot: true,
    features: [
      // Marker [icon] viene parsato dal pricing renderer → Icon component
      // del design system (premium, niente emoji). Vedi PricingCard.
      "[target] Founder Interview Coach (Opportunity Analyzer + Equity + Vocab)",
      "[sparkles] Interview Copilot live con teleprompter + audio capture {soon}",
      "Candidature illimitate",
      "Tutti gli ATS pubblici supportati (Greenhouse, Lever, Ashby, Workable, Personio, Recruitee e altri), con invio automatico opzionale",
      "CV optimization AI multi-variante",
      "Cover letter AI personalizzata",
      "Formato DOCX, PDF e Europass",
      "Analytics avanzata (funnel, geo, heatmap)",
      "Supporto prioritario (<4h)",
      "API access {soon}",
      "Cancelli in qualsiasi momento",
    ],
    stripePriceIdEnv: "STRIPE_PRICE_ID_PRO_PLUS",
    cta: "Attiva il piano",
    highlight: true,
    badge: "Consigliato",
  },
};

export const TIER_LIST: TierConfig[] = [TIERS.free, TIERS.pro, TIERS.pro_plus];

/**
 * Gli account in prova restano sul tier tecnico `free`. Questo cap consente
 * loro di vedere valore ogni giorno senza trasformare la prova in consumo AI
 * senza guardrail.
 */
export const FREE_TRIAL_DAYS = 7;
export const FREE_TRIAL_DAILY_APPLICATION_LIMIT = 5;

export function registrationTrialEnd(createdAt: Date | string): Date {
  return new Date(new Date(createdAt).getTime() + FREE_TRIAL_DAYS * 86400_000);
}

// One-time transition explicitly requested on 23 September 2026. These are
// absolute timestamps: login, deployment and onboarding never restart them.
export const EARLY_USER_TRIAL_COHORT_CUTOFF = "2026-09-23T12:43:08.000Z";
export const EARLY_USER_TRIAL_FINAL_END = "2026-09-25T12:43:08.000Z";

type TrialDates = { createdAt?: Date | string; trialGraceEndsAt?: Date | string | null; trialEndsAt?: Date | string | null; trialExtensionEndsAt?: Date | string | null };

/** Trial end from signup only (registration window or the fixed early-user deadline). */
export function baseTrialEnd(user: TrialDates): Date | null {
  const createdAt = user.createdAt ? new Date(user.createdAt) : null;
  // The legacy field identifies the original extension recipients only. Its
  // stored date no longer grants any configurable/rolling grace period.
  if (createdAt && createdAt.getTime() < Date.parse(EARLY_USER_TRIAL_COHORT_CUTOFF)
      && user.trialGraceEndsAt && Number.isFinite(new Date(user.trialGraceEndsAt).getTime())) {
    return new Date(EARLY_USER_TRIAL_FINAL_END);
  }
  return createdAt ? registrationTrialEnd(createdAt) : user.trialEndsAt ? new Date(user.trialEndsAt) : null;
}

/**
 * One-off extra free week granted after the trial ended (see trial-extension.ts).
 * Only the dedicated trialExtensionEndsAt column extends a trial: trialEndsAt,
 * trialGraceEndsAt, login, onboarding and setup never restart it.
 */
export function trialExtensionEnd(user: TrialDates): Date | null {
  if (!user.trialExtensionEndsAt) return null;
  const ext = new Date(user.trialExtensionEndsAt);
  if (!Number.isFinite(ext.getTime())) return null;
  const base = baseTrialEnd(user);
  return !base || ext.getTime() > base.getTime() ? ext : null;
}

/** The granted extra week is running now. It needs a card like any active trial. */
export function trialExtensionActive(user: TrialDates, now = Date.now()): boolean {
  return (trialExtensionEnd(user)?.getTime() ?? 0) > now;
}

export function trialEnd(user: TrialDates): Date | null {
  return trialExtensionEnd(user) ?? baseTrialEnd(user);
}

/**
 * Stripe Checkout rejects subscription_data.trial_end less than 48 hours in the
 * future ("Has to be at least 48 hours in the future", Stripe API reference).
 * With less left we clamp it to now + 49h (1h margin): the customer is charged
 * later than the app trial end, never earlier and never immediately. Omitting
 * trial_end instead would charge on confirmation, a surprise charge.
 */
export const STRIPE_MIN_TRIAL_MS = 48 * 3_600_000;
const STRIPE_TRIAL_MARGIN_MS = 3_600_000;
export function stripeCheckoutTrialEnd(trialEndsAt: Date, now = Date.now()): { trialEnd: Date; clamped: boolean } {
  const min = now + STRIPE_MIN_TRIAL_MS + STRIPE_TRIAL_MARGIN_MS;
  return trialEndsAt.getTime() >= min ? { trialEnd: trialEndsAt, clamped: false } : { trialEnd: new Date(min), clamped: true };
}

/**
 * Ritorna i limiti effettivi per un tier.
 */
export function getLimits(tier: Tier): {
  monthlyApplications: number;
  portals: number;
  hasAdvancedAnalytics: boolean;
  hasPrioritySupport: boolean;
} {
  const t = TIERS[tier];
  return {
    monthlyApplications:
      t.monthlyApplications === "unlimited" ? Infinity : t.monthlyApplications,
    portals: t.portals === "all" ? Infinity : t.portals,
    hasAdvancedAnalytics: t.analytics === "advanced",
    hasPrioritySupport: t.prioritySupport,
  };
}

/**
 * Helper UI: ritorna il tier corretto da stringa DB.
 */
export function normalizeTier(t: string | null | undefined): Tier {
  if (t === "pro" || t === "pro_plus") return t;
  return "free";
}

/**
 * Whitelist di email con accesso Pro+ permanente senza pagamento.
 * Bypassa paywall, rate limit mensile, gate di feature premium.
 * Aggiungere email SOLO qui (lowercase) — non in DB — così non c'è modo
 * di trasformarsi in Pro+ senza un deploy.
 *
 * Le email vengono canonicalizzate prima del match (vedi canonicalEmail):
 *  - Gmail: punti e "+tag" sono ignorati → foo.bar+x@gmail.com == foobar@gmail.com
 *  - googlemail.com trattato come gmail.com
 *  - Altri provider: solo lowercase + trim
 */
const LIFETIME_PRO_PLUS_EMAILS_RAW = [
  "antonella.lasalandra07@gmail.com",
  "umbertogeraci0@gmail.com",
];

function canonicalEmail(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  const at = trimmed.lastIndexOf("@");
  if (at < 0) return trimmed;
  let local = trimmed.slice(0, at);
  let domain = trimmed.slice(at + 1);
  // Strip +tag (Gmail-style plus addressing) — valido su molti provider
  const plus = local.indexOf("+");
  if (plus >= 0) local = local.slice(0, plus);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") {
    // Gmail ignora i punti nel local part
    local = local.replace(/\./g, "");
  }
  return `${local}@${domain}`;
}

const LIFETIME_PRO_PLUS_EMAILS = new Set<string>(
  LIFETIME_PRO_PLUS_EMAILS_RAW.map(canonicalEmail),
);

export function isLifetimeProPlus(email: string | null | undefined): boolean {
  if (!email) return false;
  return LIFETIME_PRO_PLUS_EMAILS.has(canonicalEmail(email));
}

/**
 * Ritorna il tier effettivo per un utente, considerando la whitelist.
 * Usare questo ovunque si prenda la decisione "può l'utente X fare Y?"
 * invece di `normalizeTier(user.tier)`.
 */
export function effectiveTier(user: {
  tier?: string | null;
  email?: string | null;
  createdAt?: Date | string;
  trialGraceEndsAt?: Date | string | null;
  trialExtensionEndsAt?: Date | string | null; trialEndsAt?: Date | string | null;
}): Tier {
  if (isLifetimeProPlus(user.email)) return "pro_plus";
  const base = normalizeTier(user.tier);
  // Prova Pro con carta richiesta (dalla registrazione): Free → Pro fino a scadenza.
  if (base === "free" && (trialEnd(user)?.getTime() ?? 0) > Date.now()) return "pro";
  return base;
}

/** Stato della prova gratuita per UI/email. */
export function trialState(user: { tier?: string | null; email?: string | null; createdAt?: Date | string;
  trialGraceEndsAt?: Date | string | null;
  trialExtensionEndsAt?: Date | string | null; trialEndsAt?: Date | string | null; stripeSubscriptionId?: string | null }): {
  status: "none" | "active" | "ended";
  endsAt: Date | null;
  daysLeft: number;
} {
  // A permanent Pro+ entitlement is not a completed trial.  Returning
  // "ended" here made the owner-facing billing UI incorrectly say that
  // applications were blocked even though every actual access gate permits
  // this account.
  if (isLifetimeProPlus(user.email)) return { status: "none", endsAt: null, daysLeft: 0 };
  if (!trialEnd(user) || normalizeTier(user.tier) !== "free") return { status: "none", endsAt: null, daysLeft: 0 };
  const endsAt = trialEnd(user)!;
  const msLeft = endsAt.getTime() - Date.now();
  return { status: msLeft > 0 ? "active" : "ended", endsAt, daysLeft: Math.max(0, Math.ceil(msLeft / 86400_000)) };
}

/**
 * Cap giornaliero effettivo. Le preferenze controllano Pro/Pro+, mentre Free
 * è limitato a 5 candidature al giorno durante la prova e a zero alla scadenza.
 */
export function dailyApplicationLimit(
  user: { tier?: string | null; email?: string | null; createdAt?: Date | string;
  trialGraceEndsAt?: Date | string | null;
  trialExtensionEndsAt?: Date | string | null; trialEndsAt?: Date | string | null; stripeSubscriptionId?: string | null },
  preferredCap?: number | null,
): number {
  if (isLifetimeProPlus(user.email)) return Math.max(1, Math.min(100, preferredCap ?? 100));
  if (normalizeTier(user.tier) === "free") {
    return trialState(user).status === "active" ? FREE_TRIAL_DAILY_APPLICATION_LIMIT : 0;
  }
  return Math.max(1, Math.min(100, preferredCap ?? 10));
}

/** Un account Free fuori dalla prova deve passare dalla schermata di pagamento. */
export function isApplicationAccessPaused(
  user: { tier?: string | null; email?: string | null; createdAt?: Date | string;
  trialGraceEndsAt?: Date | string | null;
  trialExtensionEndsAt?: Date | string | null; trialEndsAt?: Date | string | null; stripeSubscriptionId?: string | null },
): boolean {
  return !isLifetimeProPlus(user.email) && normalizeTier(user.tier) === "free" && trialState(user).status !== "active";
}

/**
 * Per le nuove prove un Customer Stripe non basta: può derivare da un
 * checkout abbandonato. L'app si apre soltanto dopo che il webhook ha
 * registrato una subscription `trialing` o `active`, cioè con un metodo
 * di pagamento effettivamente raccolto da Stripe Checkout.
 */
export function requiresPaymentMethodBeforeApp(
  user: {
    tier?: string | null;
    email?: string | null;
    createdAt?: Date | string;
    trialGraceEndsAt?: Date | string | null;
    trialExtensionEndsAt?: Date | string | null;
    trialEndsAt?: Date | string | null;
    subscriptionStatus?: string | null;
  },
): boolean {
  if (isLifetimeProPlus(user.email) || normalizeTier(user.tier) !== "free") return false;
  if (user.subscriptionStatus === "active" || user.subscriptionStatus === "trialing") return false;
  return trialState(user).status === "active";
}

/**
 * Feature gate set: tutte le entitlement check le centralizziamo qui
 * così UI, server e API leggono dalla stessa logica. Aggiungere una
 * nuova feature premium = aggiungere una entry sotto + un boolean
 * sui TierConfig sopra. Niente if-tier sparsi nel codebase.
 */
export type PremiumFeature = "founder_coach" | "interview_copilot";

const FEATURE_TIER_REQUIRED: Record<PremiumFeature, Tier> = {
  founder_coach: "pro_plus",
  interview_copilot: "pro_plus",
};

export function canAccess(
  user: { tier?: string | null; email?: string | null },
  feature: PremiumFeature,
): boolean {
  const eff = effectiveTier(user);
  const required = FEATURE_TIER_REQUIRED[feature];
  // Ordine: free < pro < pro_plus
  const rank: Record<Tier, number> = { free: 0, pro: 1, pro_plus: 2 };
  return rank[eff] >= rank[required];
}

export function requiredTierFor(feature: PremiumFeature): Tier {
  return FEATURE_TIER_REQUIRED[feature];
}

/** UX copy helper per il paywall in-page */
export const FEATURE_LABELS: Record<PremiumFeature, { name: string; blurb: string }> = {
  founder_coach: {
    name: "Founder Interview Coach",
    blurb:
      "Opportunity Analyzer, Equity Coach, Negotiation Scripts e vocabolario founder-level. Pensato per CTO, Tech Co-Founder e ruoli AI Builder.",
  },
  interview_copilot: {
    name: "Interview Copilot live (in arrivo)",
    blurb:
      "Teleprompter live durante il colloquio: audio capture da Google Meet, trascrizione automatica, suggerimenti AI in tempo reale. Funzionalità in arrivo — ti avvisiamo appena è pronta. Nel frattempo usa il Mock Interview per allenarti.",
  },
};


/** Intervallo di fatturazione. Il mensile è sempre il default. */
export type BillingInterval = "month" | "year";

/** Prezzi annuali (EUR/anno). Nessuno sconto dichiarato: solo equivalente mensile. */
export const ANNUAL_PRICING = {
  pro: { price: 299, priceDisplay: "€299", monthlyEquivalentDisplay: { it: "€24,92", en: "€24.92" } },
  pro_plus: { price: 499, priceDisplay: "€499", monthlyEquivalentDisplay: { it: "€41,58", en: "€41.58" } },
} as const;

/** Qualsiasi valore diverso da "year" torna al mensile. */
export function normalizeInterval(value: unknown): BillingInterval {
  return value === "year" ? "year" : "month";
}

/**
 * Quota gratuita: gli utenti senza accesso pagato/prova valido (Free a prova
 * scaduta, prova senza carta, abbonamento past_due/canceled/scaduto) possono
 * ricevere fino a N candidature automatiche ogni 7 giorni mobili.
 * Override: FREE_WEEKLY_APPLY_QUOTA (intero >= 0; 0 disattiva la quota).
 */
export const DEFAULT_FREE_WEEKLY_APPLY_QUOTA = 5;
export const FREE_QUOTA_WINDOW_DAYS = 7;

export function freeWeeklyApplyQuota(env: Record<string, string | undefined> = process.env): number {
  const raw = env.FREE_WEEKLY_APPLY_QUOTA?.trim();
  if (!raw) return DEFAULT_FREE_WEEKLY_APPLY_QUOTA;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? Math.min(n, 100) : DEFAULT_FREE_WEEKLY_APPLY_QUOTA;
}

export function freeQuotaWindowStart(now = new Date()): Date {
  return new Date(now.getTime() - FREE_QUOTA_WINDOW_DAYS * 86400_000);
}

/**
 * Stati che NON consumano la quota gratuita: l'utente non ha ricevuto nulla
 * (fallita, annullata, diagnostica). Handoff, hold e needs-answers sono
 * esclusi da `isQuotaExcludedHandoffOrHold`. Solo un invio accettato
 * (success + submittedAt nella finestra) consuma; le reservation in corso
 * occupano lo slot solo per la concorrenza.
 */
export const FREE_QUOTA_NON_CONSUMING_STATUSES = ["failed", "cancelled", "canceled", "diagnostic"];

/**
 * Reservation in corso (concorrenza). Non sono invii accettati: al fallimento
 * o handoff lo slot si libera. Vedi `isWeeklyQuotaReservation`.
 */
export const FREE_QUOTA_WORKER_INFLIGHT_STATUSES = ["optimizing", "applying", "submitting", "answers_claimed"];

type AccessUser = {
  tier?: string | null; email?: string | null; createdAt?: Date | string;
  trialGraceEndsAt?: Date | string | null;
  trialExtensionEndsAt?: Date | string | null; trialEndsAt?: Date | string | null;
  subscriptionStatus?: string | null; currentPeriodEnd?: Date | null;
};

/**
 * Accesso pagato o di prova valido (stessa regola storica del worker):
 * non in pausa per prova scaduta, carta raccolta, subscription active/trialing
 * e periodo non scaduto. Lifetime Pro+ sempre.
 */
export function hasPaidOrTrialApplicationAccess(user: AccessUser, now = new Date()): boolean {
  if (isLifetimeProPlus(user.email)) return true;
  return !isApplicationAccessPaused(user) && !requiresPaymentMethodBeforeApp(user)
    && ["active", "trialing"].includes(user.subscriptionStatus ?? "")
    && !(user.currentPeriodEnd != null && user.currentPeriodEnd <= now);
}

/**
 * true = l'utente non ha accesso pagato/prova e passa dalla quota gratuita.
 * Gli abbonamenti in pausa (Stripe pause_collection) restano esclusi a monte
 * dal gate `subscription_paused`: la pausa è una scelta esplicita dell'utente
 * di non ricevere nuovi invii.
 */
export function usesFreeWeeklyQuota(user: AccessUser, now = new Date()): boolean {
  return !hasPaidOrTrialApplicationAccess(user, now) && freeWeeklyApplyQuota() > 0;
}
