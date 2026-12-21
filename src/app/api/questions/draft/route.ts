import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { complete } from "@/lib/ai-router";
import { parseModelJson } from "@/lib/model-json";
import { parseAnswers } from "@/lib/application-answers";
import { prefersRemoteOrHybrid } from "@/lib/auto-apply-preferences";
import { rowToProfile, type CVProfile } from "@/lib/cv-profile-types";
import {
  candidateFacts, resolveCandidateFact, reusableFactKey, countryScopedScreeningKey,
  isPrivacyConsentQuestion, isMarketingOptInQuestion, isRemoteWillingnessQuestion,
} from "@/lib/candidate-facts";
import {
  parseApplicationQuestion, permitsQuestionAnswer, questionFingerprint,
  resolveExplicitApplicationAnswer,
} from "@/lib/application-question-answers";

export const runtime = "nodejs";

/**
 * Precompilazione CV-grounded delle domande di candidatura a TESTO LIBERO.
 *
 * Complementa (non sostituisce) il mapper deterministico di /api/questions:
 * quel mapper risolve i FATTI (nome, anni, idoneità legale, stipendio, consensi)
 * e questa rotta interviene SOLO sulle domande aperte che il mapper non modella
 * ("descrivi la tua esperienza con…"), scrivendo una bozza unicamente quando il
 * CV/profilo risponde con chiarezza. Vincoli (vedi piano B2):
 *  - Fondata SOLO sul CV/profilo del candidato — mai fatti inventati.
 *  - Domande di motivazione/opinione/legale/consenso/stipendio restano all'utente.
 *  - È solo una bozza da verificare: salvarla non invia nulla; l'invio resta
 *    dietro il gate "Approva invii" esistente.
 */

const payload = z
  .object({
    questions: z
      .array(
        z
          .object({
            applicationId: z.string().min(1).max(200),
            fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();

/** Soglia di confidenza: sotto questa, la domanda resta all'utente. */
const CONFIDENCE_GATE = 0.72;

function errorResponse(code: string, status: number) {
  return NextResponse.json({ error: code }, { status, headers: { "Cache-Control": "no-store" } });
}
function safeParse(value: string): unknown {
  try { return JSON.parse(value); } catch { return null; }
}

/** Contesto CV compatto per il grounding; limitato per contenere il costo token. */
function profileContext(profile: CVProfile, extra: { yearsExperience?: number | null; englishLevel?: string | null }): string {
  const data = {
    title: profile.title || undefined,
    summary: profile.summary || undefined,
    yearsExperience: extra.yearsExperience ?? undefined,
    englishLevel: extra.englishLevel || undefined,
    skills: profile.skills.slice(0, 40).map((skill) => skill.name),
    languages: profile.languages.map((language) => (language.level ? `${language.name} (${language.level})` : language.name)),
    experiences: profile.experiences.slice(0, 8).map((experience) => ({
      role: experience.role,
      company: experience.company,
      dates: [experience.startDate, experience.endDate || "present"].filter(Boolean).join("–"),
      summary: experience.description || undefined,
      bullets: (experience.bullets ?? []).slice(0, 5),
    })),
    education: profile.education.slice(0, 4).map((entry) => ({ degree: entry.degree, school: entry.school, notes: entry.notes || undefined })),
  };
  return JSON.stringify(data).slice(0, 7000);
}

export async function POST(request: NextRequest) {
  try {
    // Lettura autenticata via cookie: richiedi l'origine esatta anche in sviluppo.
    if (request.headers.get("origin") !== request.nextUrl.origin || request.headers.get("sec-fetch-site") === "cross-site") {
      return errorResponse("invalid_origin", 403);
    }
    const user = await getCurrentUser();
    if (!user) return errorResponse("unauthenticated", 401);
    if (!request.headers.get("content-type")?.startsWith("application/json")) return errorResponse("invalid_payload", 415);

    const reader = request.body?.getReader();
    if (!reader) return errorResponse("invalid_payload", 400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 32000) {
        await reader.cancel();
        return errorResponse("payload_too_large", 413);
      }
      chunks.push(value);
    }
    let json: unknown;
    try { json = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { return errorResponse("invalid_payload", 400); }
    const parsed = payload.safeParse(json);
    if (!parsed.success) return errorResponse("invalid_payload", 400);

    const refs = parsed.data.questions;
    const applicationIds = [...new Set(refs.map((ref) => ref.applicationId))];

    const [apps, profileRow, preferences, userFacts, globalAnswers] = await Promise.all([
      prisma.application.findMany({
        where: { userId: user.id, status: "needs_answers", id: { in: applicationIds } },
        select: {
          id: true, pendingQuestionsJson: true, userProvidedAnswersJson: true,
          job: { select: { company: true, title: true, location: true } },
        },
      }),
      prisma.cVProfile.findUnique({ where: { userId: user.id } }),
      prisma.userPreferences.findUnique({ where: { userId: user.id }, select: { applicationAnswersJson: true, locationsJson: true, availableFrom: true, portfolioUrl: true } }),
      prisma.user.findUnique({ where: { id: user.id }, select: { email: true, name: true, yearsExperience: true, englishLevel: true, noticePeriod: true, privacyConsentAt: true, euAuthorized: true, onboardedAt: true } }),
      prisma.userAnswer.findMany({ where: { userId: user.id, source: "user" }, select: { label: true, kind: true, answer: true, source: true, answeredAt: true, optionsJson: true } }),
    ]);

    const profile = profileRow ? rowToProfile(profileRow) : null;
    // Senza un CV su cui fondarsi non c'è nulla da precompilare.
    if (!profile || (!profile.summary.trim() && profile.experiences.length === 0 && profile.skills.length === 0)) {
      return NextResponse.json({ drafts: [], locale: user.locale }, { headers: { "Cache-Control": "no-store" } });
    }
    const facts = candidateFacts(profile, {
      ...(userFacts ?? user),
      availableFrom: preferences?.availableFrom,
      portfolioUrl: preferences?.portfolioUrl,
      euAuthorized: userFacts?.onboardedAt ? userFacts.euAuthorized : null,
    }, parseAnswers(preferences?.applicationAnswersJson), globalAnswers);
    const appById = new Map(apps.map((app) => [app.id, app]));

    // Insieme idoneo: domande a testo libero che il mapper deterministico NON
    // possiede, non legali/consenso/marketing, senza risposta esplicita.
    type Eligible = { fingerprint: string; label: string; kind: string; options: string[] };
    const eligibleByFingerprint = new Map<string, Eligible>();
    for (const ref of refs) {
      if (eligibleByFingerprint.has(ref.fingerprint)) continue;
      const app = appById.get(ref.applicationId);
      if (!app) continue;
      const pending = safeParse(app.pendingQuestionsJson ?? "[]");
      const question = Array.isArray(pending)
        ? pending.map(parseApplicationQuestion).find((value) => value && questionFingerprint(value) === ref.fingerprint)
        : null;
      if (!question) continue;
      if (question.kind !== "text" && question.kind !== "textarea") continue;   // solo testo libero
      if (reusableFactKey(question.label)) continue;                            // fatto/legale/stipendio → solo deterministico
      if (countryScopedScreeningKey(question.label)) continue;                  // visto / diritto al lavoro / sponsorizzazione
      if (isPrivacyConsentQuestion(question.label) || isMarketingOptInQuestion(question.label) || isRemoteWillingnessQuestion(question.label)) continue;
      const explicit = resolveExplicitApplicationAnswer(app.userProvidedAnswersJson, app.id, question);
      if (explicit.answer || explicit.conflict) continue;                       // già risposta / in conflitto
      const resolved = resolveCandidateFact(question, {
        facts, privacyConsentAt: userFacts?.privacyConsentAt,
        company: app.job.company, jobLocation: app.job.location,
        workRemote: prefersRemoteOrHybrid(preferences?.locationsJson),
      });
      if (resolved.answer) continue;                                            // il mapper lo suggerisce già
      eligibleByFingerprint.set(ref.fingerprint, { fingerprint: ref.fingerprint, label: question.label, kind: question.kind, options: question.options });
    }

    const eligible = [...eligibleByFingerprint.values()].slice(0, 12);
    if (!eligible.length) return NextResponse.json({ drafts: [], locale: user.locale }, { headers: { "Cache-Control": "no-store" } });

    const en = user.locale === "en";
    const system = [
      "Sei l'assistente di LavorAI. Precompili alcune domande a testo libero dei form di candidatura usando SOLO il CV/profilo del candidato qui sotto.",
      "REGOLE FERREE:",
      '1. Precompila una domanda SOLO se il CV/profilo contiene chiaramente l\'informazione. Altrimenti "grounded": false e "answer": "".',
      "2. MAI inventare competenze, esperienze, numeri, date, aziende o titoli non presenti nel CV. Nessuna esagerazione o superlativo non supportato.",
      '3. NON rispondere a domande di motivazione ("perché vuoi lavorare qui"), opinione, preferenze, idoneità legale/visto, consenso privacy/marketing o stipendio: per queste "grounded": false.',
      "4. Risposte concise (max ~90 parole), in prima persona, fattuali.",
      `5. Scrivi le risposte in ${en ? "inglese" : "italiano"}.`,
      '6. "basis": cita in breve DOVE nel CV si fonda la risposta (ruolo/azienda/skill/bullet). Se non puoi citare una fonte precisa → "grounded": false.',
      '7. "confidence": numero 0..1 = quanto il CV risponde CHIARAMENTE alla domanda (non quanto è bella la risposta).',
      'Rispondi con un oggetto JSON: {"answers":[{"index":number,"grounded":boolean,"answer":string,"basis":string,"confidence":number}]}.',
    ].join("\n");

    const list = eligible.map((item, index) => `[${index}] (${item.kind}) ${item.label}`).join("\n");
    const userPrompt = `PROFILO (JSON):\n${profileContext(profile, { yearsExperience: userFacts?.yearsExperience, englishLevel: userFacts?.englishLevel })}\n\nDOMANDE:\n${list}\n\nPer ciascuna domanda precompila SOLO se il profilo risponde con chiarezza; altrimenti grounded=false.`;

    const { text } = await complete({ task: "questions_autofill", system, user: userPrompt, maxTokens: 1800, json: true, temperature: 0.2 });

    let rawAnswers: Array<{ index?: unknown; grounded?: unknown; answer?: unknown; basis?: unknown; confidence?: unknown }> = [];
    try {
      const parsedModel = parseModelJson<{ answers?: unknown }>(text);
      if (Array.isArray(parsedModel?.answers)) rawAnswers = parsedModel.answers as typeof rawAnswers;
    } catch {
      return errorResponse("draft_failed", 502);
    }

    const draftByFingerprint = new Map<string, { answer: string; basis: string }>();
    for (const item of rawAnswers) {
      const index = typeof item.index === "number" ? item.index : Number(item.index);
      if (!Number.isInteger(index) || index < 0 || index >= eligible.length) continue;
      const candidate = eligible[index];
      if (draftByFingerprint.has(candidate.fingerprint)) continue;
      const grounded = item.grounded === true;
      const confidence = typeof item.confidence === "number" ? item.confidence : Number(item.confidence);
      const answer = typeof item.answer === "string" ? item.answer.trim() : "";
      const basis = typeof item.basis === "string" ? item.basis.trim() : "";
      if (!grounded || !(confidence >= CONFIDENCE_GATE) || !answer || !basis) continue;
      if (!permitsQuestionAnswer({ label: candidate.label, kind: candidate.kind, options: candidate.options }, answer)) continue;
      draftByFingerprint.set(candidate.fingerprint, { answer, basis: basis.slice(0, 240) });
    }

    // Riporta ogni bozza su tutti i riferimenti (applicationId, fingerprint) richiesti.
    const drafts = refs.flatMap((ref) => {
      const draft = draftByFingerprint.get(ref.fingerprint);
      return draft ? [{ applicationId: ref.applicationId, fingerprint: ref.fingerprint, answer: draft.answer, basis: draft.basis }] : [];
    });

    return NextResponse.json({ drafts, locale: user.locale }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    // Nessun provider configurato / provider giù → il client invita a rispondere a mano.
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    const unavailable = message.includes("nessun provider") || message.includes("api_key");
    return errorResponse("drafts_unavailable", unavailable ? 503 : 500);
  }
}
