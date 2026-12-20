import { getToken } from "next-auth/jwt";
import { prisma } from "@/lib/db";
import { accessUserSelect } from "@/lib/user-selects";
import { accessUnavailableResponse } from "@/lib/access-unavailable";
import { isApplicationAccessPaused, requiresPaymentMethodBeforeApp } from "@/lib/billing";
import { isAdmin } from "@/lib/admin";
import { allowedAfterTrialExpiry, expiredTrialRedirect, requiresTrialAccess } from "@/lib/trial-access";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isBotUserAgent } from "@/lib/bot-ua";

/**
 * Proxy (ex-middleware in Next 15): due responsabilità accoppiate
 * perché Next supporta un solo proxy file.
 *
 *  1. Auth gate: route protette richiedono una sessione next-auth.
 *     In dev: se NEXTAUTH non è configurata (AUTH_SECRET mancante),
 *     bypassa così il demo user continua a funzionare.
 *
 *  2. Geo-detect i18n: alla prima visita setta il cookie NEXT_LOCALE
 *     in base a `x-vercel-ip-country`. Country = "IT" → italiano,
 *     tutto il resto → inglese. L'utente può sovrascriverlo dal
 *     LanguageSwitcher.
 */

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/applications",
  "/cv",
  "/preferences",
  "/analytics",
  "/inbox",
  "/posta",
  "/settings",
  "/account-data",
  "/admin",
];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Un solo dominio canonico. Ha effetto non appena www.lavorai.it viene
  // assegnato a questo progetto Vercel (oggi punta ancora al vecchio sito).
  const requestHost = request.headers.get("host")?.split(":")[0]?.toLowerCase();
  if (requestHost === "www.lavorai.it" || request.nextUrl.hostname.toLowerCase() === "www.lavorai.it") {
    const canonical = request.nextUrl.clone();
    canonical.hostname = "lavorai.it";
    canonical.port = "";
    return NextResponse.redirect(canonical, 308);
  }

  // ── Auth gate ──────────────────────────────────────────────────────
  const needsAuth = PROTECTED_PREFIXES.some((p) => pathname.startsWith(p));
  let response: NextResponse | null = null;
  if (needsAuth && process.env.NODE_ENV === "production") {
    const token =
      request.cookies.get("authjs.session-token")?.value ??
      request.cookies.get("__Secure-authjs.session-token")?.value;
    if (!token) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      response = NextResponse.redirect(loginUrl);
    }
  }

  // ── Admin route protection ─────────────────────────────────────────
  // Block /admin/* routes for non-admins (security: prevent direct URL access)
  if (!response && pathname.startsWith("/admin")) {
    const secureCookie = request.cookies.getAll().some(({ name }) => name.startsWith("__Secure-authjs.session-token"));
    const token = await getToken({ req: request, secret: process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET, secureCookie });
    if (token?.sub) {
      let user;
      try {
        user = await prisma.user.findUnique({ where: { id: token.sub }, select: accessUserSelect });
      } catch (error) {
        console.error("[proxy] admin access lookup failed", {
          code: error && typeof error === "object" && "code" in error ? error.code : "unknown",
        });
        return accessUnavailableResponse(pathname);
      }
      // Redirect non-admins to dashboard (fail secure)
      if (user && !isAdmin(user.email)) {
        return pathname.startsWith("/api/admin")
          ? NextResponse.json({ error: "admin_required", message: "Admin access required" }, { status: 403 })
          : NextResponse.redirect(new URL("/dashboard", request.url));
      }
    }
  }

  if (!response && requiresTrialAccess(pathname)) {
    const secureCookie = request.cookies.getAll().some(({ name }) => name.startsWith("__Secure-authjs.session-token"));
    const token = await getToken({ req: request, secret: process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET, secureCookie });
    if (token?.sub) {
      let user;
      try {
        user = await prisma.user.findUnique({ where: { id: token.sub }, select: accessUserSelect });
      } catch (error) {
        // Fail closed, but return a browser-renderable response rather than an
        // uncaught proxy exception. Do not hide schema drift behind free access.
        console.error("[proxy] access lookup failed", {
          code: error && typeof error === "object" && "code" in error ? error.code : "unknown",
        });
        return accessUnavailableResponse(pathname);
      }
      if (user && !isAdmin(user.email) && isApplicationAccessPaused(user) && !allowedAfterTrialExpiry(pathname)) {
        return pathname.startsWith("/api/")
          ? NextResponse.json({ error: "trial_expired", message: "Free trial expired", redirect: "/trial-expired" }, { status: 402 })
          : NextResponse.redirect(new URL(expiredTrialRedirect(pathname), request.url));
      }
      if (user && !isAdmin(user.email) && requiresPaymentMethodBeforeApp(user)) {
        return pathname.startsWith("/api/")
          ? NextResponse.json({ error: "payment_method_required", message: "Completa la verifica della carta su Stripe.", redirect: "/start-membership" }, { status: 402 })
          : NextResponse.redirect(new URL("/start-membership", request.url));
      }
    }
  }

  if (!response) response = NextResponse.next();

  // ── Geo-detect i18n cookie (skip su API e asset) ───────────────────
  const skipI18n =
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next/") ||
    /\.[a-z0-9]+$/i.test(pathname); // file con estensione (favicon, .png, ecc.)

  // I crawler non ricevono cookie di lingua: vedono sempre l'italiano
  // (vedi src/i18n/request.ts). Senza questo Googlebot, che esplora da IP
  // USA, indicizzerebbe la versione inglese di lavorai.it.
  if (!skipI18n && !isBotUserAgent(request.headers.get("user-agent"))) {
    const existing = request.cookies.get("NEXT_LOCALE")?.value;
    if (existing !== "it" && existing !== "en") {
      const country = (
        request.headers.get("x-vercel-ip-country") ?? ""
      ).toUpperCase();
      const accept = (
        request.headers.get("accept-language") ?? ""
      ).toLowerCase();

      let locale: "it" | "en" = "it";
      if (country && country !== "IT") locale = "en";
      else if (!country && accept.startsWith("en")) locale = "en";

      response.cookies.set("NEXT_LOCALE", locale, {
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
        sameSite: "lax",
      });
    }
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
