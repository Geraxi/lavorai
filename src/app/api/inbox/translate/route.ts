import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { complete } from "@/lib/ai-router";
import { parseModelJson } from "@/lib/model-json";

export const runtime = "nodejs";

/**
 * Traduzione server delle email in arrivo. È il FALLBACK della traduzione
 * on-device del browser (InboxMessageTranslation): il client prova prima il
 * Translator API locale — che non invia nulla — e chiama questa rotta solo se
 * il browser non lo supporta. Il contenuto email passa al provider AI: la UI
 * etichetta sempre il risultato come traduzione automatica e tiene l'originale
 * a un tap. Nessuna invenzione: traduce e basta, non riassume né risponde.
 */

const TARGETS = { en: "English", it: "Italian" } as const;
type Target = keyof typeof TARGETS;

const payload = z
  .object({
    // I corpi email realistici sono brevi; 12k caratteri coprono il caso tipico
    // senza far degenerare l'output del modello.
    body: z.string().trim().min(1).max(12000).refine((value) => !value.includes("\0")),
    subject: z.string().trim().max(998).optional(),
    target: z.enum(["en", "it"]),
  })
  .strict();

type TranslateResult = { sourceLanguage: string; subject: string; body: string };

function errorResponse(code: string, status: number) {
  return NextResponse.json({ error: code }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  try {
    // Mutazione autenticata via cookie: richiedi l'origine esatta anche in sviluppo.
    if (request.headers.get("origin") !== request.nextUrl.origin || request.headers.get("sec-fetch-site") === "cross-site") {
      return errorResponse("invalid_origin", 403);
    }
    const session = await auth();
    if (!session?.user?.id) return errorResponse("unauthenticated", 401);
    if (!request.headers.get("content-type")?.startsWith("application/json")) return errorResponse("invalid_payload", 415);

    const reader = request.body?.getReader();
    if (!reader) return errorResponse("invalid_payload", 400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 64000) {
        await reader.cancel();
        return errorResponse("message_too_long", 413);
      }
      chunks.push(value);
    }
    let json: unknown;
    try {
      json = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return errorResponse("invalid_payload", 400);
    }
    const parsed = payload.safeParse(json);
    if (!parsed.success) return errorResponse("invalid_payload", 400);

    const { body, subject, target } = parsed.data;
    const targetName = TARGETS[target as Target];

    const system = [
      `You are a professional translator for a jobseeker's email inbox.`,
      `Translate the email below into ${targetName}.`,
      `Preserve the meaning, tone, names, companies, numbers, dates, URLs and line breaks exactly.`,
      `Do NOT add, remove, summarize, answer, or comment on anything — only translate.`,
      `Detect the source language.`,
      `Respond with a JSON object: {"sourceLanguage": <ISO 639-1 code, e.g. "de">, "subject": <translated subject, "" if none>, "body": <translated body>}.`,
      `If the email is already in ${targetName}, return it unchanged with the detected language code.`,
    ].join(" ");

    const user = `SUBJECT:\n${subject?.trim() || "(none)"}\n\nBODY:\n${body}`;

    const { text } = await complete({
      task: "inbox_translate",
      system,
      user,
      maxTokens: 6000,
      json: true,
      temperature: 0.2,
    });

    let result: TranslateResult;
    try {
      const raw = parseModelJson<Partial<TranslateResult>>(text);
      if (typeof raw.body !== "string" || !raw.body.trim()) throw new Error("empty");
      result = {
        sourceLanguage: typeof raw.sourceLanguage === "string" ? raw.sourceLanguage.slice(0, 12) : "",
        subject: typeof raw.subject === "string" ? raw.subject : "",
        body: raw.body,
      };
    } catch {
      return errorResponse("translation_failed", 502);
    }

    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    // Nessun provider configurato / provider giù → il client mostra "copia originale".
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    const unavailable = message.includes("nessun provider") || message.includes("api_key");
    return errorResponse("translation_unavailable", unavailable ? 503 : 500);
  }
}
