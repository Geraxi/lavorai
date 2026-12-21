import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { recordAiHealth } from "@/lib/ai-health-state";
import { normalizeUsage, recordAiUsage, type ProviderUsage } from "@/lib/ai-usage";

/**
 * Router AI multi-provider. Ogni feature ("task") ha un provider+modello
 * primario e uno di fallback; se il primario fallisce per crediti, rate
 * limit o errore server, si passa al secondario. I task che alimentano
 * l'auto-apply sono OpenAI-first; Anthropic resta un fallback operativo
 * opzionale durante la migrazione.
 *
 * Env:
 *   ANTHROPIC_API_KEY, OPENAI_API_KEY
 *   OPENAI_MODEL_STRONG (default gpt-5.6-terra), OPENAI_MODEL_FAST (default gpt-5.6-luna)
 *   ANTHROPIC_MODEL_STRONG (default claude-sonnet-5), ANTHROPIC_MODEL_FAST (default claude-haiku-4-5-20251001)
 *   AI_SPLIT_CV_OPTIMIZATION=0..100  → quota OpenAI per task Anthropic-first (legacy)
 *   AI_TASK_<TASK>=anthropic|openai   → forza il primario di un task
 */

export type AiTask =
  | "cv_optimization"   // CV + lettera per annuncio (pesante, qualità alta)
  | "cv_profile_full"   // estrazione profilo completa (una tantum)
  | "cv_profile_quick"  // parse rapido
  | "form_answers"      // risposte ai form ATS
  | "email_extract"     // trova l'email del recruiter in una pagina
  | "interview"         // interview buddy / copilot
  | "founder_coach"
  | "admin_assistant"
  | "inbox_translate"   // traduzione email in arrivo (fallback server dell'on-device)
  | "questions_autofill" // bozze CV-grounded per domande di candidatura a testo libero
  | "editorial";

type Provider = "anthropic" | "openai";
type Tier = "strong" | "fast";

const TASK_DEFAULTS: Record<AiTask, { primary: Provider; tier: Tier }> = {
  cv_optimization: { primary: "openai", tier: "strong" },
  cv_profile_full: { primary: "openai", tier: "strong" },
  cv_profile_quick: { primary: "openai", tier: "fast" },
  form_answers: { primary: "openai", tier: "fast" },
  email_extract: { primary: "openai", tier: "fast" },
  interview: { primary: "openai", tier: "strong" },
  founder_coach: { primary: "anthropic", tier: "strong" },
  admin_assistant: { primary: "anthropic", tier: "strong" },
  inbox_translate: { primary: "openai", tier: "fast" },
  questions_autofill: { primary: "openai", tier: "fast" },
  editorial: { primary: "openai", tier: "strong" },
};

function model(provider: Provider, tier: Tier): string {
  if (provider === "openai") return tier === "strong" ? process.env.OPENAI_MODEL_STRONG ?? "gpt-5.6-terra" : process.env.OPENAI_MODEL_FAST ?? "gpt-5.6-luna";
  return tier === "strong" ? process.env.ANTHROPIC_MODEL_STRONG ?? "claude-sonnet-5" : process.env.ANTHROPIC_MODEL_FAST ?? "claude-haiku-4-5-20251001";
}

function available(p: Provider): boolean {
  return p === "openai" ? !!process.env.OPENAI_API_KEY : !!process.env.ANTHROPIC_API_KEY;
}

/** Ordine provider per un task: forzatura env → split percentuale → default; il secondo è il fallback. */
export function providerOrder(task: AiTask): Provider[] {
  const forced = process.env[`AI_TASK_${task.toUpperCase()}`] as Provider | undefined;
  let primary: Provider = forced === "openai" || forced === "anthropic" ? forced : TASK_DEFAULTS[task].primary;
  const split = Number(process.env[`AI_SPLIT_${task.toUpperCase()}`] ?? 0);
  if (!forced && split > 0 && Math.random() * 100 < split) primary = "openai";
  const other: Provider = primary === "openai" ? "anthropic" : "openai";
  return [primary, other].filter(available);
}

/** Errori per cui ha senso passare al provider successivo. */
export function isFailoverError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const status = (err as { status?: number })?.status;
  return (
    status === 401 ||
    status === 402 ||
    status === 403 ||
    status === 404 ||
    status === 429 ||
    (status != null && status >= 500) ||
    /credit|quota|rate limit|overloaded|insufficient|billing|model.*not found|unsupported model|empty response|incomplete|529/.test(
      msg,
    )
  );
}

let anthropicClient: Anthropic | null = null;
let openaiClient: OpenAI | null = null;
export function anthropic(): Anthropic { return (anthropicClient ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })); }
export function openai(): OpenAI { return (openaiClient ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY })); }

export interface CompleteInput {
  task: AiTask;
  system: string;
  user: string;
  maxTokens: number;
  /** Chiedi JSON puro (OpenAI Responses API: text.format json_object). */
  json?: boolean;
  temperature?: number;
}

/**
 * Completamento testuale con failover. Ritorna il testo e il provider usato.
 * OpenAI usa la Responses API in modalità stateless (`store: false`) perché
 * gli input possono contenere CV e altri dati personali. Anthropic resta il
 * fallback per i task configurati nel router.
 */
export type CompleteResult = {
  text: string;
  provider: Provider;
  model: string;
  latencyMs: number;
  usage: ProviderUsage | null;
};

export async function complete(input: CompleteInput): Promise<CompleteResult> {
  const order = providerOrder(input.task);
  if (order.length === 0) throw new Error("Nessun provider AI configurato (ANTHROPIC_API_KEY / OPENAI_API_KEY)");
  let lastErr: unknown = null;
  for (const p of order) {
    const m = model(p, TASK_DEFAULTS[input.task].tier);
    const startedAt = Date.now();
    try {
      if (p === "openai") {
        const res = await openai().responses.create({
          model: m,
          max_output_tokens: input.maxTokens,
          ...(input.temperature === undefined ? {} : { temperature: input.temperature }),
          store: false,
          instructions:
            input.system +
            (input.json
              ? "\nRispondi esclusivamente con un oggetto JSON valido."
              : ""),
          input: input.user,
          ...(input.json
            ? { text: { format: { type: "json_object" as const } } }
            : {}),
        });
        recordAiUsage({ task: input.task, provider: p, model: m, usage: res.usage });
        const text = res.output_text?.trim() ?? "";
        if (!text) {
          throw new Error(
            `OpenAI empty response (${res.status}${res.incomplete_details?.reason ? `: ${res.incomplete_details.reason}` : ""})`,
          );
        }
        const latencyMs = Date.now() - startedAt;
        await recordAiHealth({
          provider: p,
          ok: true,
          model: m,
          source: input.task,
          latencyMs,
        });
        return { text, provider: p, model: m, latencyMs, usage: normalizeUsage(p, res.usage) };
      }
      const res = await anthropic().messages.create({
        model: m,
        max_tokens: input.maxTokens,
        ...(input.temperature === undefined ? {} : { temperature: input.temperature }),
        system: input.system,
        messages: [{ role: "user", content: input.user }],
      });
      recordAiUsage({ task: input.task, provider: p, model: m, usage: res.usage });
      const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      const latencyMs = Date.now() - startedAt;
      await recordAiHealth({
        provider: p,
        ok: true,
        model: m,
        source: input.task,
        latencyMs,
      });
      return { text, provider: p, model: m, latencyMs, usage: normalizeUsage(p, res.usage) };
    } catch (err) {
      lastErr = err;
      const status = typeof (err as { status?: number })?.status === "number" ? (err as { status: number }).status : undefined;
      const errorClass = err instanceof Error ? err.name : "Error";
      await recordAiHealth({
        provider: p,
        ok: false,
        model: m,
        source: input.task,
        message: `${errorClass}${status != null ? ` ${status}` : ""}`,
        latencyMs: Date.now() - startedAt,
      });
      if (!isFailoverError(err) || p === order[order.length - 1]) throw err;
      console.warn(`[ai-router] ${input.task}: ${p}/${m} fallito (${errorClass}${status != null ? ` ${status}` : ""}), passo al fallback`);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("AI: nessun provider disponibile");
}
