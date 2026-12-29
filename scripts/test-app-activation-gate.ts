import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appActivationRedirect, ACTIVATION_GATE_SINCE } from "../src/lib/onboarding-access";

// Value-first activation gate: new sign-ups must be verified, past the payment
// step, and have completed onboarding (CV + preferences + profile + free demo)
// before the authenticated (app) area renders. Existing accounts (created before
// the launch cutoff) are grandfathered past the two NEW gates (verify +
// onboarding) but still face the pre-existing trial/payment gates. This guards
// that funnel ordering, the grandfathering cutoff, and the admin bypass.

// Test the intended active-trial scenario at the rollout date, not weeks later.
Date.now = () => ACTIVATION_GATE_SINCE.getTime() + 2 * 86_400_000;
const newAccount = new Date(ACTIVATION_GATE_SINCE.getTime() + 86_400_000); // created after launch
const oldAccount = new Date(ACTIVATION_GATE_SINCE.getTime() - 86_400_000); // pre-launch → grandfathered
const future = new Date(Date.now() + 5 * 86_400_000);                      // 5 days out → trial active
const FOUNDER = "umbertogeraci0@gmail.com";

// 1. Admin (founder) bypasses the gate even with a completely empty profile.
assert.equal(
  appActivationRedirect({ email: FOUNDER, emailVerified: null, onboardedAt: null, tier: "free", createdAt: newAccount }),
  null,
  "admin bypasses the activation gate",
);

// 2. New account, email verification checked FIRST: an unverified post-launch
//    user is routed to the login verify flow before any other step (ordering).
assert.equal(
  appActivationRedirect({
    email: "nuovo@utente.it", emailVerified: null, onboardedAt: null,
    tier: "free", createdAt: newAccount, trialEndsAt: future, subscriptionStatus: null,
  }),
  "/login?verify=required",
  "unverified new user is routed to verify before anything else",
);

// 3. New account, verified free user still in trial but without a payment method
//    → must add a card before the app opens (pre-existing billing gate preserved).
assert.equal(
  appActivationRedirect({
    email: "nuovo@utente.it", emailVerified: newAccount, onboardedAt: newAccount,
    tier: "free", createdAt: newAccount, trialEndsAt: future, subscriptionStatus: null,
  }),
  "/start-membership",
  "verified trial user without a payment method is routed to membership",
);

// 4. New account, verified + paying, but NOT onboarded → guided into onboarding.
//    This is the core new gate the activation requirement adds.
assert.equal(
  appActivationRedirect({
    email: "paga@utente.it", emailVerified: newAccount, onboardedAt: null,
    tier: "pro", createdAt: newAccount, subscriptionStatus: "active",
  }),
  "/onboarding",
  "verified paying new user who has not onboarded is routed to onboarding",
);

// 5. New account, fully activated → may enter the app.
assert.equal(
  appActivationRedirect({
    email: "pronto@utente.it", emailVerified: newAccount, onboardedAt: newAccount,
    tier: "pro", createdAt: newAccount, subscriptionStatus: "active",
  }),
  null,
  "verified + paid + onboarded user may use the app",
);

// 6. Grandfathering: an EXISTING (pre-launch) paying user who is unverified AND
//    not onboarded is NOT routed through the new gates — they keep their access.
assert.equal(
  appActivationRedirect({
    email: "vecchio@utente.it", emailVerified: null, onboardedAt: null,
    tier: "pro", createdAt: oldAccount, subscriptionStatus: "active",
  }),
  null,
  "existing (pre-launch) user is grandfathered past the verify + onboarding gates",
);

// 7. Grandfathering does NOT waive the pre-existing gates: an existing free user
//    in trial without a payment method still has to add a card (applies to all).
assert.equal(
  appActivationRedirect({
    email: "vecchio@utente.it", emailVerified: null, onboardedAt: null,
    tier: "free", createdAt: oldAccount, trialEndsAt: future, subscriptionStatus: null,
  }),
  "/start-membership",
  "pre-existing payment gate still applies to grandfathered users",
);

// Source-level: the (app) layout actually enforces the gate, and does so
// BEFORE rendering the app shell. A regression that dropped the call or moved
// it after render would reopen the app to incomplete users.
const layout = readFileSync("src/app/(app)/layout.tsx", "utf8");
const callAt = layout.indexOf("appActivationRedirect(user)");
assert.ok(callAt > 0, "(app) layout calls appActivationRedirect(user)");
const redirectAt = layout.indexOf("redirect(activationRedirect)");
assert.ok(redirectAt > callAt, "(app) layout redirects when the gate returns a path");
const shellAt = layout.indexOf("<AppShell");
assert.ok(shellAt > redirectAt, "activation gate runs before the app shell renders");
// Billing redirects are now centralised in the helper, not inlined twice.
assert.ok(!layout.includes('redirect("/trial-expired")'), "trial-expired redirect is centralised in appActivationRedirect");
assert.ok(!layout.includes('redirect("/start-membership")'), "start-membership redirect is centralised in appActivationRedirect");

console.log(
  "PASS activation gate: new-user funnel (verify → trial → payment → onboarding) enforced before the (app) shell; existing users grandfathered past the new gates; admins bypass.",
);
