// Pure URL helpers. No network, data or credentials.
const GREENHOUSE_FORM_HOSTS = new Set(["boards.greenhouse.io", "job-boards.greenhouse.io", "jobs.greenhouse.io"]);

export function greenhouseJobUrl(raw: string): { url: URL; board: string; id: string } | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.port || url.username || url.password || !GREENHOUSE_FORM_HOSTS.has(url.hostname)) return null;
    const match = url.pathname.match(/^\/(?:([a-z0-9-]+)\/)?jobs\/([0-9]+)(?:\/apply)?\/?$/i);
    if (!match) return null;
    return { url, board: match[1]?.toLowerCase() ?? "", id: match[2] };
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
