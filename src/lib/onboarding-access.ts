import { isAdmin } from "@/lib/admin";
import { isApplicationAccessPaused, requiresPaymentMethodBeforeApp } from "@/lib/billing";

type OnboardingUser = Parameters<typeof requiresPaymentMethodBeforeApp>[0] & {
  emailVerified?: Date | string | null;
};

/** Shared by the page and handlers: client state never completes activation. */
export function onboardingAccessBlock(user: OnboardingUser) {
  if (isAdmin(user.email)) return null;
  if (!user.emailVerified) return {
    status: 403, error: "email_verification_required",
    message: "Verifica la tua email e accedi prima di continuare.", redirect: "/login?verify=required",
  };
  if (isApplicationAccessPaused(user)) return {
    status: 402, error: "trial_expired",
    message: "Attiva un abbonamento per continuare.", redirect: "/trial-expired",
  };
  if (requiresPaymentMethodBeforeApp(user)) return {
    status: 402, error: "payment_method_required",
    message: "Aggiungi una carta e attendi la conferma di Stripe prima di completare il profilo.", redirect: "/start-membership",
  };
  return null;
}

type AppAccessUser = Parameters<typeof requiresPaymentMethodBeforeApp>[0] & {
  emailVerified?: Date | string | null;
  onboardedAt?: Date | string | null;
};

/**
 * Value-first activation gate for the authenticated (app) area.
 *
 * Returns the path an incomplete user must be redirected to, or null when the
 * user may enter the app. The order mirrors the real activation funnel, so
 * each step is only reached once the previous one is satisfied:
 *   1. email verified          → /login?verify=required
 *   2. trial still usable       → /trial-expired
 *   3. payment method on file   → /start-membership
 *   4. onboarding completed     → /onboarding  (CV + preferences + profile + free demo)
 *
 * `onboardedAt` is written only at the end of the onboarding wizard (after the
 * CV, role/location preferences, the seniority/English/notice details, and the
 * free demo), so it is a faithful single signal for "verified + onboarded + CV
 * + all other info". Admins bypass the gate. Every redirect target lives
 * OUTSIDE the (app) route group, so the gate can never redirect onto itself.
 */
export function appActivationRedirect(user: AppAccessUser): string | null {
  if (isAdmin(user.email)) return null;
  if (!user.emailVerified) return "/login?verify=required";
  if (isApplicationAccessPaused(user)) return "/trial-expired";
  if (requiresPaymentMethodBeforeApp(user)) return "/start-membership";
  if (!user.onboardedAt) return "/onboarding";
  return null;
}
