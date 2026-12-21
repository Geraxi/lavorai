import Stripe from "stripe";
import { TIERS, type BillingInterval, type Tier } from "@/lib/billing";

let cached: Stripe | null = null;

/**
 * Stripe client lazy. La chiave viene dall'env STRIPE_SECRET_KEY.
 * In dev puoi usare chiavi di test (sk_test_...).
 */
export function stripe(): Stripe {
  if (cached) return cached;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error(
      "STRIPE_SECRET_KEY mancante. Aggiungila a .env.local per usare il billing.",
    );
  }
  cached = new Stripe(key, { apiVersion: "2026-03-25.dahlia" });
  return cached;
}

/**
 * Mapping da Stripe priceId al tier business.
 * Letto da env in modo che lo stesso codice lavori in test e prod.
 */
export function priceIdToTier(priceId: string): Tier | null {
  // Un env var mancante è `undefined`: non deve mai combaciare con un priceId.
  const match = (envName: string) => {
    const configured = process.env[envName];
    return Boolean(configured) && priceId === configured;
  };
  if (!priceId) return null;
  const legacyMatch = (envName: string) =>
    process.env[envName]?.split(",").some((id) => id.trim() === priceId) ?? false;
  const pro = match("STRIPE_PRICE_ID_PRO") || match("STRIPE_PRICE_ID_PRO_ANNUAL")
    || legacyMatch("STRIPE_LEGACY_PRICE_IDS_PRO");
  const proPlus = match("STRIPE_PRICE_ID_PRO_PLUS") || match("STRIPE_PRICE_ID_PRO_PLUS_ANNUAL")
    || legacyMatch("STRIPE_LEGACY_PRICE_IDS_PRO_PLUS");
  // Unknown or ambiguously configured IDs must not grant a paid tier.
  return pro === proPlus ? null : pro ? "pro" : "pro_plus";
}

/**
 * Restituisce il priceId per tier+intervallo, oppure null se non configurato.
 * Nessun fallback tra intervalli: un annuale mancante NON ricade sul mensile.
 */
export function tierToPriceId(tier: Tier, interval: BillingInterval = "month"): string | null {
  if (interval === "year") {
    const envName =
      tier === "pro" ? "STRIPE_PRICE_ID_PRO_ANNUAL"
      : tier === "pro_plus" ? "STRIPE_PRICE_ID_PRO_PLUS_ANNUAL"
      : null;
    return envName ? process.env[envName] || null : null;
  }
  const cfg = TIERS[tier];
  if (!cfg.stripePriceIdEnv) return null;
  return process.env[cfg.stripePriceIdEnv] || null;
}

/** Coupon referral: 1 mese gratis (100%, una volta). Creato al volo se manca. */
export const REFERRAL_COUPON_ID = "LAVORAI-REFERRAL-1M";
export async function ensureReferralCoupon(s: Stripe): Promise<string> {
  try {
    await s.coupons.retrieve(REFERRAL_COUPON_ID);
  } catch {
    await s.coupons.create({ id: REFERRAL_COUPON_ID, percent_off: 100, duration: "once", name: "Referral · 1 mese gratis" });
  }
  return REFERRAL_COUPON_ID;
}
