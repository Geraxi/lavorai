/**
 * Proxy favicon lookup for CompanyLogo.
 *
 * DuckDuckGo's icon service returns HTTP 404 with a valid PNG body for unknown
 * domains. Browsers treat that as a successful <img> load (onLoad, not onError),
 * so the client would otherwise paint DDG's placeholder instead of initials.
 * This route only forwards real 2xx icon bytes.
 */

const DOMAIN_RE =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i;

export async function GET(request: Request) {
  const domain = new URL(request.url).searchParams.get("domain")?.trim().toLowerCase() ?? "";
  if (!DOMAIN_RE.test(domain) || domain.endsWith(".invalid") || domain.endsWith(".test") || domain.endsWith(".localhost")) {
    return new Response(null, { status: 400 });
  }

  const upstream = await fetch(`https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`, {
    headers: { Accept: "image/*,*/*" },
    // Cache successful lookups at the edge/CDN for a day.
    next: { revalidate: 86_400 },
  });

  if (!upstream.ok) {
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": "public, max-age=3600" },
    });
  }

  const body = await upstream.arrayBuffer();
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": upstream.headers.get("content-type") || "image/x-icon",
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
    },
  });
}
