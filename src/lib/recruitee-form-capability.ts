/** Publication and form shape only; never candidate eligibility or permission to send. */
export type FormCapability = 'standard' | 'questions' | 'unsupported' | 'closed' | 'unknown';
const STANDARD = new Set(['cv', 'cover_letter', 'phone', 'name', 'email', 'referrer']);
const UPLOAD = new Set(['file', 'photo', 'attachment', 'image', 'video']);
export function classifyRecruiteeForm(offer: Record<string, unknown>): FormCapability {
  if (typeof offer.status !== 'string') return 'unknown';
  if (offer.status !== 'published') return 'closed';
  // Missing/malformed question schema is not proof of a standard form.
  if (!Array.isArray(offer.open_questions)) return 'unknown';
  if (!Object.keys(offer).some(key => key.startsWith('options_'))) return 'unknown';
  let questions = false;
  for (const [key, value] of Object.entries(offer)) {
    if (!key.startsWith('options_')) continue;
    const required = value === true || ['required', 'on'].includes(String(value).toLowerCase());
    if (required && !STANDARD.has(key.slice(8))) return 'unsupported';
  }
  for (const value of offer.open_questions) {
    if (!value || typeof value !== 'object') return 'unknown';
    const q = value as Record<string, unknown>;
    if (q.kind === 'infobox') continue;
    if (typeof q.required !== 'boolean') return 'unknown';
    if (!q.required) continue;
    if (UPLOAD.has(String(q.kind).toLowerCase())) return 'unsupported';
    questions = true;
  }
  return questions ? 'questions' : 'standard';
}
export function canonicalRecruiteeOffer(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.search || u.hash ||
      !/^[a-z0-9-]+\.recruitee\.com$/.test(u.hostname) || !/^\/o\/[a-zA-Z0-9_-]+\/?$/.test(u.pathname)) return null;
    return u.origin + u.pathname.replace(/\/$/, '');
  } catch { return null; }
}

/** GET-only offer schema observation. Never POSTs or submits. */
export type RecruiteeOfferObservation = {
  at: Date;
  capability: FormCapability | null;
  providerId?: string;
};

/**
 * Fetch the public Recruitee offer JSON and classify the form.
 * Used by catalogue refresh and by lazy admission probes when capability is null.
 */
export async function inspectRecruiteeOffer(
  url: string,
  fetcher: typeof fetch = fetch,
  at = new Date(),
): Promise<RecruiteeOfferObservation> {
  const canonical = canonicalRecruiteeOffer(url);
  if (!canonical) return { at, capability: "unknown" };
  const u = new URL(canonical);
  try {
    const response = await fetcher(
      `${u.origin}/api/offers/${encodeURIComponent(u.pathname.split("/")[2])}`,
      {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(12_000),
        headers: { Accept: "application/json" },
      },
    );
    if (response.status === 404 || response.status === 410) return { at, capability: "closed" };
    if (!response.ok || !response.body) return { at, capability: null };
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1_000_000) {
        await reader.cancel();
        return { at, capability: null };
      }
      chunks.push(value);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!body.offer || typeof body.offer !== "object") return { at, capability: "unknown" };
    const offer = body.offer as Record<string, unknown>;
    return {
      at,
      capability: offer.id == null ? "unknown" : classifyRecruiteeForm(offer),
      providerId: offer.id == null ? undefined : String(offer.id),
    };
  } catch {
    return { at, capability: null };
  }
}

/**
 * Board sync must not wipe a live standard/questions classification on every
 * upsert. Reset only when the offer identity changed, the row was closed, or
 * the stored capability is already unusable (closed/unknown).
 */
export function shouldResetRecruiteeCatalogueEvidence(
  existing: {
    url: string;
    applicationFormCapability: string | null;
    closedAt: Date | null;
  } | null | undefined,
  incomingUrl: string,
): boolean {
  if (!existing) return false;
  const previous = canonicalRecruiteeOffer(existing.url);
  const next = canonicalRecruiteeOffer(incomingUrl);
  if (!previous || !next || previous !== next) return true;
  if (existing.closedAt) return true;
  const capability = existing.applicationFormCapability;
  return capability === "closed" || capability === "unknown";
}
