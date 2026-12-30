import { observeSubmission } from "./submission-proof";
import type { PortalAdapter, ApplyInput, ApplyOutcome } from "./types";
import { abortIfFieldsWrong, inspectLivePage } from "./page-guards";

/**
 * SmartRecruiters ATS — `jobs.smartrecruiters.com/<company>/<jobId>` o
 * `careers.smartrecruiters.com/<company>/<jobId>`.
 * Form pubblico, no login. Stack moderno (Vue/React) — selettori basati
 * su data-testid o name. La job page ha un bottone "I'm interested" che
 * apre il form. Esiste anche `<url>/apply` come URL diretto in alcuni
 * setup.
 *
 * Campi: firstName, lastName, email, phone, resume upload, GDPR consent.
 */

function trustedUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || !/(^|\.)smartrecruiters\.com$/i.test(url.hostname)) return null;
    return url;
  } catch { return null; }
}

function oneClickCompany(url: URL): string | null {
  const match = url.pathname.match(/^\/oneclick-ui\/company\/([^/]+)\/publication\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/i);
  return match?.[1]?.toLowerCase() ?? null;
}

function sameListing(target: URL, actual: URL): boolean {
  const [, company, id] = target.pathname.split("/");
  const [, actualCompany, actualId] = actual.pathname.split("/");
  if (!company || !id || company.toLowerCase() !== actualCompany?.toLowerCase() || !actualId) return false;
  if (id === actualId) return true;
  // Public SmartRecruiters listings may append the human-readable slug to the
  // same numeric ID. Never accept a redirect to a different posting.
  const key = (part: string) => part.match(/^(\d+)(?:-|$)/)?.[1];
  return !!key(id) && key(id) === key(actualId);
}

const LEGACY_FIRST = 'input[name="firstName"], input[id*="firstName" i], input[placeholder*="First name" i], input[name="lastName"]';
const ONE_CLICK_FIRST = 'input#first-name-input';
const ONE_CLICK_LAST = 'input#last-name-input';
const ONE_CLICK_EMAIL = 'input#email-input, input#confirm-email-input';

// The current OneClick flow has a Next step and different shadow DOM controls,
// including a profile-photo upload, a second email and a country-coded phone.
// Opening its official public link is safe; uploading or advancing it is not
// supported yet. Use the existing manual queue, with no candidate transmission.
function oneClickHandoff(visible: boolean): ApplyOutcome {
  return {
    ok: false, status: "missing_field", refusedBeforeSubmit: true,
    error: visible
      ? "Il sistema di candidatura ufficiale SmartRecruiters richiede più passaggi. Completa il modulo del datore di lavoro con i documenti preparati. Nessun dato del candidato trasmesso e nessuna candidatura inviata."
      : "Il sistema di candidatura ufficiale SmartRecruiters richiede un controllo manuale. Nessun dato del candidato trasmesso e nessuna candidatura inviata.",
  };
}

function unsafeDestination(): ApplyOutcome {
  return { ok: false, status: "not_eligible", refusedBeforeSubmit: true,
    error: "Destinazione SmartRecruiters non verificabile. Nessun dato del candidato trasmesso e nessuna candidatura inviata." };
}

export const smartrecruitersAdapter: PortalAdapter = {
  id: "smartrecruiters",
  label: "SmartRecruiters",
  matches(url: string): boolean {
    return !!trustedUrl(url);
  },
  async apply(page, input: ApplyInput): Promise<ApplyOutcome> {
    const target = trustedUrl(input.jobUrl);
    if (!target) return unsafeDestination();
    const company = target.pathname.split("/")[1]?.toLowerCase();
    if (oneClickCompany(target)) return oneClickHandoff(false);
    if (!company) return unsafeDestination();
    target.pathname = target.pathname.replace(/\/$/, "").replace(/\/apply$/i, "");
    target.hash = "";
    const derived = new URL(target);
    derived.pathname += "/apply";
    // Open the real listing first; its visible CTA binds the UUID public form
    // to the posting. /apply is only a fallback for older forms.
    const candidates = [target.toString(), derived.toString()];

    let formFound = false;
    let lastTriedUrl = "";
    for (const tryUrl of candidates) {
      lastTriedUrl = tryUrl;
      try {
        await page.goto(tryUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
      } catch { continue; }
      const landed = trustedUrl(page.url());
      if (!landed) return unsafeDestination();
      if (oneClickCompany(landed)) {
        if (oneClickCompany(landed) !== company) return unsafeDestination();
        return oneClickHandoff(false); // not linked from the observed listing
      }
      if (!sameListing(target, landed)) return unsafeDestination();
      const stopped = await inspectLivePage(page);
      if (stopped) return stopped;

      const official = page.locator('a#st-apply:visible, a[href*="/oneclick-ui/company/"]:visible').first();
      if (await official.count()) {
        const href = await official.getAttribute("href");
        let destination: URL | null = null;
        try { destination = href ? trustedUrl(new URL(href, landed).toString()) : null; } catch { /* invalid link */ }
        if (!destination) return unsafeDestination();
        const formCompany = oneClickCompany(destination);
        if (formCompany) {
          if (formCompany !== company || landed.hostname !== destination.hostname) return unsafeDestination();
          try {
            await page.goto(destination.toString(), { waitUntil: "domcontentloaded", timeout: 15_000 });
          } catch { return oneClickHandoff(false); }
          const actual = trustedUrl(page.url());
          if (!actual || actual.origin !== destination.origin || actual.pathname !== destination.pathname) return unsafeDestination();
          try {
            await page.locator(ONE_CLICK_FIRST).first().waitFor({ state: "visible", timeout: 8_000 });
            const visible = await page.locator(ONE_CLICK_LAST).first().isVisible() && await page.locator(ONE_CLICK_EMAIL).count() >= 2;
            return oneClickHandoff(visible);
          } catch { return oneClickHandoff(false); }
        }
      }

      // Legacy form. Never click a CTA after form fields are already visible,
      // and recheck the destination after navigation before touching data.
      if (!await page.locator(LEGACY_FIRST).first().isVisible().catch(() => false)) {
        const interestedBtn = page.locator(
          'button:has-text("I\'m interested"), a:has-text("I\'m interested"), button:has-text("Apply"), a:has-text("Apply Now"), button:has-text("Mi interessa")',
        );
        if ((await interestedBtn.count()) > 0) {
          await interestedBtn.first().click({ timeout: 2_000 }).catch(() => void 0);
          await page.waitForTimeout(800);
        }
      }
      const resolved = trustedUrl(page.url());
      if (!resolved) return unsafeDestination();
      if (oneClickCompany(resolved)) return oneClickCompany(resolved) === company ? oneClickHandoff(false) : unsafeDestination();
      if (!sameListing(target, resolved)) return unsafeDestination();
      try {
        await page.locator(LEGACY_FIRST).first().waitFor({ timeout: 8_000 });
        const ready = trustedUrl(page.url());
        if (!ready || !sameListing(target, ready)) return unsafeDestination();
        formFound = true;
        break;
      } catch { /* no legacy fields */ }
    }

    if (!formFound) {
      return {
        ok: false,
        status: "form_not_found",
        error: `Form SmartRecruiters non rilevato (provati ${candidates.length} URL, ultimo: ${lastTriedUrl}).`,
      };
    }

    try {
      const emailToUse = input.profile.email?.trim() || input.userEmail;
      const phoneToUse = input.profile.phone?.trim() || input.userPhone;

      await page
        .locator(
          'input[name="firstName"], input[id*="firstName" i], input[placeholder*="First name" i]',
        )
        .first()
        .fill(input.profile.firstName || "")
        .catch(() => void 0);

      await page
        .locator(
          'input[name="lastName"], input[id*="lastName" i], input[placeholder*="Last name" i]',
        )
        .first()
        .fill(input.profile.lastName || "")
        .catch(() => void 0);

      await page
        .locator('input[name="email"], input[type="email"]')
        .first()
        .fill(emailToUse)
        .catch(() => void 0);

      if (phoneToUse) {
        await page
          .locator(
            'input[name="phoneNumber"], input[name*="phone" i], input[type="tel"]',
          )
          .first()
          .fill(phoneToUse)
          .catch(() => void 0);
      }

      // Upload CV
      const cvInput = page.locator(
        'input[type="file"][name*="resume" i], input[type="file"][name*="cv" i], input[type="file"]',
      );
      if ((await cvInput.count()) === 0) {
        return {
          ok: false,
          status: "missing_field",
          error: "Input upload CV non trovato (SmartRecruiters).",
        };
      }
      await cvInput.first().setInputFiles(input.cvLocalPath);

      // LinkedIn URL field se presente
      const li = input.profile.links?.find((l) => /linkedin/i.test(l.url));
      if (li) {
        await page
          .locator(
            'input[name*="linkedin" i], input[placeholder*="LinkedIn" i]',
          )
          .first()
          .fill(li.url)
          .catch(() => void 0);
      }

      // Cover letter
      const clTextarea = page.locator(
        'textarea[name*="cover" i], textarea[name*="message" i], textarea[placeholder*="cover" i]',
      );
      if ((await clTextarea.count()) > 0) {
        await clTextarea.first().fill(input.coverLetterText).catch(() => void 0);
      }

      // Custom questions
      try {
        const { fillCustomQuestions } = await import("./generic-fill");
        const { buildAnswerContext } = await import("./web-form");
        const r = await fillCustomQuestions(page, input.answers, { context: buildAnswerContext(input) });
        if (r.filled > 0) {
          console.log(
            `[smartrecruiters] custom questions filled: ${r.filled} (${r.matched.slice(0, 4).join(", ")})`,
          );
        }
      } catch (err) {
        console.warn("[smartrecruiters] generic-fill failed", err);
      }

      // Required consents and declarations need explicit user answers.
      const { prepareRequiredAnswers } = await import("./web-form");
      const unanswered = await prepareRequiredAnswers(page, input);
      if (unanswered) return unanswered;
      const guarded = await inspectLivePage(page);
      if (guarded) return guarded;
      const wrong = await abortIfFieldsWrong(page, input);
      if (wrong) return wrong;
      if (input.dryRun) {
        return { ok: true, status: "submitted", confirmation: "DRY_RUN" };
      }

      // reCAPTCHA detection — SmartRecruiters lo usa su alcuni form
      const recaptcha = await page
        .locator('iframe[src*="recaptcha"], div[class*="g-recaptcha"]')
        .count()
        .catch(() => 0);
      if (recaptcha > 0) {
        return {
          ok: false,
          status: "captcha",
          error:
            "Form SmartRecruiters protetto da reCAPTCHA — submit automatico bloccato.",
        };
      }

      const submit = page.locator(
        'button[type="submit"]:visible, button:visible:has-text("Submit"), button:visible:has-text("Apply"), button:visible:has-text("Send application"), button:visible:has-text("Invia")',
      );
      if ((await submit.count()) === 0) {
        return {
          ok: false,
          status: "missing_field",
          error: "Bottone submit SmartRecruiters non trovato.",
        };
      }
      return (await observeSubmission(page, "smartrecruiters", input.jobUrl,
        () => submit.first().click({ timeout: 5_000 }), input.beforeSubmit, { applicationId: input.applicationId })).outcome;
    } catch (err) {
      return {
        ok: false,
        status: "unknown_error",
        error:
          err instanceof Error
            ? err.message
            : "Errore imprevisto SmartRecruiters",
      };
    }
  },
};
