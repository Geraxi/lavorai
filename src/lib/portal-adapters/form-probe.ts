/**
 * Cheap HTTP preflight for public ATS apply forms.
 *
 * Goal: detect form_not_found BEFORE optimizeCV / tailor LLM calls (~40–60s),
 * so a 300s Vercel drain does not burn AI budget on unreachable forms.
 *
 * Never posts a candidacy. Never solves CAPTCHAs. Employer-keyed Candidate
 * Submission APIs (Greenhouse Harvest, Lever, Workable, Ashby) are intentionally
 * unused here — those keys belong to the employer, not to a third-party apply
 * agent. Recruitee’s public careers-site candidate endpoint is already handled
 * by the Recruitee adapter (HTTP apply), not by this probe.
 */

export type FormProbeResult =
  | { status: "present"; detail: string }
  | { status: "missing"; detail: string }
  | { status: "unknown"; detail: string };

const UA = "LavorAIBot/1.0 (+https://lavorai.it; form-probe)";
const TIMEOUT_MS = 8_000;

async function getText(url: string, redirect: RequestRedirect = "follow"): Promise<{ ok: boolean; status: number; finalUrl: string; body: string }> {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" },
      redirect,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await response.text();
    return { ok: response.ok, status: response.status, finalUrl: response.url || url, body };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      finalUrl: url,
      body: err instanceof Error ? err.message : "fetch_failed",
    };
  }
}

function leverApplyCandidates(jobUrl: string): string[] {
  const base = jobUrl.replace(/\/$/, "").replace(/\/apply$/i, "");
  return [`${base}/apply`, base];
}

function personioApplyCandidates(jobUrl: string): string[] {
  try {
    const u = new URL(jobUrl);
    u.hash = "";
    const clean = u.toString().replace(/\/$/, "");
    const withApply = /\/apply\/?$/i.test(u.pathname) ? clean : `${clean}/apply`;
    return [withApply, `${clean}#apply`, clean];
  } catch {
    return [jobUrl];
  }
}

function bodyLooksLikeLeverForm(body: string): boolean {
  return /name=["']name["']/.test(body) && /name=["']email["']/.test(body);
}

function bodyLooksLikePersonioForm(body: string): boolean {
  return /name=["']first_name["']/.test(body) && /name=["']email["']/.test(body);
}

const GREENHOUSE_FORM_HOSTS = new Set(["boards.greenhouse.io", "job-boards.greenhouse.io", "jobs.greenhouse.io"]);

function greenhouseJobUrl(raw: string): { url: URL; board: string; id: string } | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.port || url.username || url.password || !GREENHOUSE_FORM_HOSTS.has(url.hostname)) return null;
    const match = url.pathname.match(/^\/(?:(?<board>[a-z0-9-]+)\/)?jobs\/(?<id>[0-9]+)(?:\/apply)?\/?$/i);
    if (!match?.groups) return null;
    return { url, board: match.groups.board?.toLowerCase() ?? "", id: match.groups.id };
  } catch {
    return null;
  }
}

/** Native route for the same requisition, or null for a nonstandard board URL. */
export function greenhouseCanonicalFormUrl(raw: string): string | null {
  const target = greenhouseJobUrl(raw);
  if (!target) return null;
  const canonical = new URL(target.url);
  canonical.hostname = "job-boards.greenhouse.io";
  canonical.pathname = `${target.board ? `/${target.board}` : ""}/jobs/${target.id}`;
  canonical.hash = "";
  return canonical.toString();
}

function bodyLooksLikeGreenhouseForm(body: string): boolean {
  const html = body.replace(/<!--[\s\S]*?-->|<(script|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  const fields = html.match(/<input\b[^>]*>/gi) ?? [];
  const has = (pattern: RegExp) => fields.some((input) => pattern.test(input));
  return has(/\s(?:id|name)=["']first[_-]name["']/i) && has(/\s(?:id|name)=["']email["']/i);
}

/** Probe whether a public apply form is reachable without opening Playwright. */
export async function probePortalForm(
  adapterId: string,
  jobUrl: string,
  fetchText: typeof getText = getText,
): Promise<FormProbeResult> {
  if (adapterId === "lever") {
    let last = "";
    for (const url of leverApplyCandidates(jobUrl)) {
      const res = await fetchText(url);
      last = `${res.status} ${res.finalUrl}`;
      if (!res.ok) continue;
      if (!/lever\.co/i.test(res.finalUrl)) {
        return { status: "missing", detail: `redirected_off_lever:${res.finalUrl}` };
      }
      if (bodyLooksLikeLeverForm(res.body)) {
        return { status: "present", detail: `lever_form:${res.finalUrl}` };
      }
    }
    return { status: "missing", detail: `lever_form_absent:${last}` };
  }

  if (adapterId === "personio") {
    let last = "";
    for (const url of personioApplyCandidates(jobUrl)) {
      const res = await fetchText(url);
      last = `${res.status} ${res.finalUrl}`;
      if (!res.ok) continue;
      if (!/personio\.(com|de)/i.test(res.finalUrl)) {
        return { status: "missing", detail: `redirected_off_personio:${res.finalUrl}` };
      }
      if (bodyLooksLikePersonioForm(res.body)) {
        return { status: "present", detail: `personio_form:${res.finalUrl}` };
      }
    }
    return { status: "missing", detail: `personio_form_absent:${last}` };
  }

  if (adapterId === "greenhouse") {
    const target = greenhouseJobUrl(jobUrl);
    if (!target) return { status: "unknown", detail: "greenhouse_unrecognized_job_url" };
    const canonical = new URL(greenhouseCanonicalFormUrl(jobUrl)!);
    const legacy = new URL(target.url);
    legacy.pathname = canonical.pathname + "/apply";
    legacy.hash = "";
    const fetchGreenhouse = fetchText === getText ? (url: string) => getText(url, "error") : fetchText;
    let detail = "greenhouse_form_not_in_html";
    for (const candidate of new Set([canonical.toString(), legacy.toString()])) {
      const res = await fetchGreenhouse(candidate);
      if (!res.ok) {
        detail = `greenhouse_http_${res.status}`;
        continue;
      }
      const resolved = greenhouseJobUrl(res.finalUrl);
      if (!resolved || resolved.id !== target.id || resolved.board !== target.board) {
        detail = "greenhouse_job_route_mismatch";
        continue;
      }
      if (bodyLooksLikeGreenhouseForm(res.body)) {
        return { status: "present", detail: `greenhouse_form:${res.finalUrl}` };
      }
      detail = "greenhouse_form_not_in_html";
    }
    // A non-200 or JS-only HTML is inconclusive, never proof the job is closed.
    return { status: "unknown", detail };
  }

  return { status: "unknown", detail: `no_probe_for_${adapterId}` };
}

/** Prefer the first probe URL that actually contains the form (Personio /apply). */
export function preferredApplyUrl(adapterId: string, jobUrl: string, probeDetail: string): string {
  const m = probeDetail.match(/:(https?:\/\/\S+)/);
  if (m?.[1]) return m[1];
  if (adapterId === "personio") {
    try {
      const u = new URL(jobUrl);
      u.hash = "";
      const clean = u.toString().replace(/\/$/, "");
      return /\/apply\/?$/i.test(u.pathname) ? clean : `${clean}/apply`;
    } catch {
      return jobUrl;
    }
  }
  if (adapterId === "lever") {
    return jobUrl.replace(/\/$/, "").replace(/\/apply$/i, "") + "/apply";
  }
  return jobUrl;
}
