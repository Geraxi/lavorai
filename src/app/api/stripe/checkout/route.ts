import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ensureReferralCoupon, stripe, tierToPriceId } from "@/lib/stripe";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { ANNUAL_PRICING, TIERS, trialEnd, type BillingInterval, type Tier, stripeCheckoutTrialEnd } from "@/lib/billing";
import { AnalyticsEvent } from "@/lib/analytics";
import { recordConversionEvent } from "@/lib/conversion-events";
import { CARD_REQUIRED_CHECKOUT } from "@/lib/stripe-subscription-access";

export const runtime = "nodejs";


const schema = z.object({
  tier: z.enum(["pro", "pro_plus"]),
  interval: z.enum(["month", "year"]).default("month"),
  // The expired-trial screen must return to itself on cancellation so the
  // user does not lose the exact recovery action they just chose.
  returnTo: z.literal("trial_expired").optional(),
});

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "unauthenticated", message: "Devi loggarti." },
      { status: 401 },
    );
  }

  // Card setup precedes profile onboarding. Email ownership is still required.
  if (!user.emailVerified) {
    return NextResponse.json({ error: "email_verification_required", message: "Verifica prima la tua email.", redirect: "/login?verify=required" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "validation", issues: parsed.error.issues },
      { status: 400 },
    );
  }
  const { tier, interval, returnTo } = parsed.data as { tier: Tier; interval: BillingInterval; returnTo?: "trial_expired" };
  const priceId = tierToPriceId(tier, interval);
  if (!priceId) {
    // Log dettagliato lato server per debugging (non esposto all'utente).
    console.error(
      `[stripe/checkout] STRIPE_PRICE_ID_${tier.toUpperCase()}${interval === "year" ? "_ANNUAL" : ""} mancante. Configuralo in Vercel env vars.`,
    );
    return NextResponse.json(
      {
        error: "pricing_not_configured",
        message: interval === "year"
          ? "Il piano annuale non è ancora disponibile. Scegli il piano mensile o scrivici."
          : "Il checkout è temporaneamente non disponibile. Riprova tra qualche minuto o scrivici.",
      },
      { status: 503 },
    );
  }

  try {
    const s = stripe();
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

    // Guardia anti-doppio abbonamento: se il customer ha già una subscription
    // viva (active/trialing/past_due), NON apriamo un secondo checkout (è
    // successo: stesso utente addebitato due volte). Lo mandiamo al portale
    // Stripe, dove può cambiare piano o aggiornare la carta.
    if (user.stripeCustomerId) {
      const existing = await s.subscriptions.list({ customer: user.stripeCustomerId, status: "all", limit: 10 });
      const live = existing.data.find((sub) => ["active", "trialing", "past_due", "unpaid"].includes(sub.status));
      if (live) {
        const portal = await s.billingPortal.sessions.create({ customer: user.stripeCustomerId, return_url: `${siteUrl}/settings` });
        return NextResponse.json({
          url: portal.url,
          alreadySubscribed: true,
          message: live.status === "past_due" || live.status === "unpaid"
            ? "Hai già un abbonamento con un pagamento in sospeso: aggiorna la carta dal portale."
            : "Hai già un abbonamento attivo: gestiscilo dal portale.",
        });
      }
    }

    // Refuse to open checkout if a partial rollout points to a different
    // price than the one the customer saw. Existing subscribers still go
    // straight to the portal and never depend on the new price.
    const checkoutValueCents = interval === "year"
      ? ANNUAL_PRICING[tier === "pro_plus" ? "pro_plus" : "pro"].price * 100
      : Math.round(TIERS[tier].price * 100);
    const price = await s.prices.retrieve(priceId);
    if (!price.active || price.currency !== "eur" || price.unit_amount !== checkoutValueCents
      || price.recurring?.interval !== interval || price.recurring?.interval_count !== 1) {
      console.error("[stripe/checkout] Checkout price does not match the catalog.", { tier, interval });
      return NextResponse.json({
        error: "pricing_mismatch",
        message: "Il checkout è temporaneamente non disponibile. Riprova tra qualche minuto o scrivici.",
      }, { status: 503 });
    }

    // Ottieni (o crea) customer Stripe
    let customerId = user.stripeCustomerId;
    if (!customerId) {
      const customer = await s.customers.create({
        email: user.email,
        name: user.name ?? undefined,
        metadata: { userId: user.id },
      });
      customerId = customer.id;
      await prisma.user.update({
        where: { id: user.id },
        data: { stripeCustomerId: customerId },
      });
    }

    // Stripe raccoglie il metodo ora; se la prova dalla registrazione è ancora
    // attiva, il primo addebito avviene alla sua scadenza.
    const fresh = await prisma.user.findUnique({ where: { id: user.id }, select: { referralCredits: true } });
    const referralCoupon = (fresh?.referralCredits ?? 0) > 0 ? await ensureReferralCoupon(s) : null;
    const registrationTrialEndsAt = trialEnd(user);
    const hasRemainingTrial = Boolean(
      user.tier === "free"
      && registrationTrialEndsAt
      && registrationTrialEndsAt.getTime() > Date.now(),
    );

    const session = await s.checkout.sessions.create({
      customer: customerId,
      mode: "subscription",
      payment_method_types: ["card"],
      payment_method_collection: "always",
      line_items: [{ price: priceId, quantity: 1 }],
      ...(referralCoupon ? { discounts: [{ coupon: referralCoupon }] } : {}),
      success_url: `${siteUrl}${returnTo === "trial_expired" ? "/trial-expired" : "/start-membership"}?subscribed=1`,
      cancel_url:
        returnTo === "trial_expired"
          ? `${siteUrl}/trial-expired?canceled=1`
          : `${siteUrl}/start-membership?canceled=1`,
      ...(referralCoupon ? {} : { allow_promotion_codes: true }),
      client_reference_id: user.id, // fallback per webhook checkout.session.completed
      subscription_data: {
        metadata: {
          userId: user.id,
          cardRequired: CARD_REQUIRED_CHECKOUT,
          tier,
          interval,
          trial: hasRemainingTrial ? "registration_trial_with_payment_method" : "none",
          referralCredit: referralCoupon ? "1" : "0",
        },
        // Stripe needs trial_end >= 48h ahead: clamp later (never charge early).
        ...(hasRemainingTrial && registrationTrialEndsAt
          ? { trial_end: Math.floor(stripeCheckoutTrialEnd(registrationTrialEndsAt).trialEnd.getTime() / 1000) }
          : {}),
      },
      locale: "it",
    });

    await recordConversionEvent(AnalyticsEvent.CHECKOUT_STARTED, {
      userId: user.id,
      plan: tier,
      path: "/api/stripe/checkout",
      valueCents: checkoutValueCents,
      properties: { checkoutSessionId: session.id, interval },
      dedupeKey: `checkout_started:${session.id}`,
    });

    return NextResponse.json({ url: session.url });
  } catch (err) {
    console.error("[/api/stripe/checkout]", err);
    return NextResponse.json(
      {
        error: "stripe_error",
        message: err instanceof Error ? err.message : "Errore Stripe",
      },
      { status: 500 },
    );
  }
}
