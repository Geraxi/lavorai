import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appActivationRedirect } from "../src/lib/onboarding-access";

// Value-first activation gate: every real user must be verified, past the
// payment step, and have completed onboarding (CV + preferences + profile +
// free demo) before the authenticated (app) area renders. This guards the
// ordering of that funnel and the admin bypass.

const now = new Date();
const future = new Date(Date.now() + 5 * 86_400_000); // 5 days out → trial active
const FOUNDER = "umbertogeraci0@gmail.com";

// 1. Admin (founder) bypasses the gate even with a completely empty profile.
assert.equal(
  appActivationRedirect({ email: FOUNDER, emailVerified: null, onboardedAt: null, tier: "free", createdAt: now }),
  null,
  "admin bypasses the activation gate",
);

// 2. Email verification is checked FIRST: an unverified user is routed to the
//    login verify flow regardless of every other missing step (ordering).
assert.equal(
  appActivationRedirect({
    email: "nuovo@utente.it", emailVerified: null, onboardedAt: null,
    tier: "free", createdAt: now, trialEndsAt: future, subscriptionStatus: null,
  }),
  "/login?verify=required",
  "unverified user is routed to verify before anything else",
);

// 3. Verified free user still in trial but without a payment method on file →
//    must add a card before the app opens (pre-existing billing gate preserved).
assert.equal(
  appActivationRedirect({
    email: "nuovo@utente.it", emailVerified: now, onboardedAt: now,
    tier: "free", createdAt: now, trialEndsAt: future, subscriptionStatus: null,
  }),
  "/start-membership",
  "verified trial user without a payment method is routed to membership",
);

// 4. Verified + paying, but NOT onboarded → guided into the onboarding wizard.
//    This is the core new gate the activation requirement adds.
assert.equal(
  appActivationRedirect({
    email: "paga@utente.it", emailVerified: now, onboardedAt: null,
    tier: "pro", createdAt: now, subscriptionStatus: "active",
  }),
  "/onboarding",
  "verified paying user who has not onboarded is routed to onboarding",
);

// 5. Fully activated user may enter the app.
assert.equal(
  appActivationRedirect({
    email: "pronto@utente.it", emailVerified: now, onboardedAt: now,
    tier: "pro", createdAt: now, subscriptionStatus: "active",
  }),
  null,
  "verified + paid + onboarded user may use the app",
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
  "PASS activation gate: verify → trial → payment → onboarding is enforced before the (app) shell renders; admins bypass.",
);
