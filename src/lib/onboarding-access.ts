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
  createdAt?: Date | string | null;
};

/**
 * Accounts created before this instant are grandfathered: the two gates added
 * with the activation feature (email verification + onboarding completion) are
 * NOT applied to them, so people who were already using the app are never
 * suddenly locked out. The pre-existing trial/payment gates still apply to
 * everyone. Sign-ups created at/after the cutoff go through the full funnel.
 */
export const ACTIVATION_GATE_SINCE = new Date("2026-12-17T00:00:00.000Z");

/**
 * Value-first activation gate for the authenticated (app) area.
 *
 * Returns the path an incomplete user must be redirected to, or null when the
 * user may enter the app. The order mirrors the real activation funnel:
 *   1. email verified          → /login?verify=required   (new gate *)
 *   2. trial still usable       → /trial-expired           (pre-existing)
 *   3. payment method on file   → /start-membership        (pre-existing)
 *   4. onboarding completed     → /onboarding              (new gate *)
 *
 * (*) The two NEW gates apply only to accounts created at/after
 * ACTIVATION_GATE_SINCE; existing accounts are grandfathered past them. A
 * missing/invalid createdAt is treated as an existing account (fail open) so we
 * never lock anyone out on incomplete data.
 *
 * `onboardedAt` is written only at the end of the onboarding wizard (after the
 * CV, role/location preferences, the seniority/English/notice details, and the
 * free demo), so it is a faithful single signal for "verified + onboarded + CV
 * + all other info". Admins bypass the gate. Every redirect target lives
 * OUTSIDE the (app) route group, so the gate can never redirect onto itself.
 */
export function appActivationRedirect(user: AppAccessUser): string | null {
  if (isAdmin(user.email)) return null;

  const createdAt = user.createdAt ? new Date(user.createdAt) : null;
  const facesNewGates =
    createdAt != null && !Number.isNaN(createdAt.getTime()) && createdAt >= ACTIVATION_GATE_SINCE;

  if (facesNewGates && !user.emailVerified) return "/login?verify=required";
  if (isApplicationAccessPaused(user)) return "/trial-expired";
  if (requiresPaymentMethodBeforeApp(user)) return "/start-membership";
  if (facesNewGates && !user.onboardedAt) return "/onboarding";
  return null;
}
