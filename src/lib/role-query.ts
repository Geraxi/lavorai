import { isInternshipTitle, ROLE_ACRONYMS, roleTokenKey, significantTokens, titleMatchesAnyRole } from "./role-match";

/**
 * Token sets for the auto-apply job query: one AND-group of title tokens per
 * role (OR across roles). Before, only the first 5 roles were queried, so a
 * user with 37 roles (sessions + preferences) never saw jobs for the other 32.
 *
 * Efficiency: roles with identical token sets are merged, and a role whose
 * tokens are a superset of another role's is dropped (the smaller set already
 * matches every title the larger one would). Capped at MAX_ROLE_GROUPS.
 */
export const MAX_ROLE_GROUPS = 40;

const ENGINEER_WORDS = new Set(["engineer", "engineers", "developer", "developers", "dev", "devs", "sviluppatore", "sviluppatori", "sviluppatrice", "programmer", "programmers"]);

/** Prisma title filter for one token. A 2-letter acronym ("AI") must be a
 * whole word: a plain substring would match "Email", "Retail", "Maintenance". */
export function titleTokenWhere(tok: string, paidRecall = false): object {
  const low = tok.toLowerCase();
  if (paidRecall) {
    const contains = (value: string) => ({ title: { contains: value, mode: "insensitive" as const } });
    if (tok === "#any-title") return contains("");
    if (tok === "#internship") return { OR: ["intern", "tirocin", "stag", "werkstudent", "student"].map(contains) };
    const key = roleTokenKey(low);
    if (key === "#engineer") return { OR: ["engineer", "develop", "sviluppat", "program", "dev"].map(contains) };
    const parts = low.match(/^(full|front|back)(stack|end)$/);
    if (parts) return { OR: [contains(low), { AND: parts.slice(1).map(contains) }] };
    return contains(key);
  }
  // Developer = Dev = Engineer (role-match ENGINEER_SYNONYMS): query every form.
  if (ENGINEER_WORDS.has(low)) return { OR: [
    { title: { contains: "engineer", mode: "insensitive" as const } },
    { title: { contains: "developer", mode: "insensitive" as const } },
    { title: { contains: "sviluppat", mode: "insensitive" as const } },
    { title: { contains: "programmer", mode: "insensitive" as const } },
    wholeWord("dev"),
  ] };
  const compound = low.match(/^(full|front|back)[\s-]?(stack|end)$/);
  if (compound) return { OR: [`${compound[1]}${compound[2]}`, `${compound[1]}-${compound[2]}`, `${compound[1]} ${compound[2]}`]
    .map((v) => ({ title: { contains: v, mode: "insensitive" as const } })) };
  if (tok.length >= 3) return { title: { contains: tok, mode: "insensitive" as const } };
  return wholeWord(tok);
}

function wholeWord(tok: string) {
  const t = (v: object) => ({ title: { ...v, mode: "insensitive" as const } });
  return { OR: [
    t({ equals: tok }), t({ startsWith: `${tok} ` }), t({ startsWith: `${tok}-` }), t({ startsWith: `${tok}/` }),
    t({ contains: ` ${tok} ` }), t({ endsWith: ` ${tok}` }), t({ contains: ` ${tok},` }), t({ contains: ` ${tok}-` }),
    t({ contains: ` ${tok}/` }), t({ contains: `/${tok} ` }), t({ contains: `(${tok}` }), t({ contains: `-${tok} ` }),
  ] };
}

type RolePrefilterAccount = {
  tier?: string | null;
  subscriptionStatus?: string | null;
  currentPeriodEnd?: Date | null;
};

export function roleTitleTokenGroups(
  roles: string[],
  max = MAX_ROLE_GROUPS,
  account?: RolePrefilterAccount,
  now = new Date(),
): string[][] {
  // Start with Stripe-active paid plans only. Trial, free, admin-granted
  // and expired plans keep the same prefilter as production.
  const normalize = account?.subscriptionStatus === "active"
    && (account.tier === "pro" || account.tier === "pro_plus")
    && (account.currentPeriodEnd == null || account.currentPeriodEnd > now);
  const groups: string[][] = [];
  const seen = new Set<string>();
  for (const role of roles) {
    const normalized = normalize ? significantTokens(role) : [];
    // The database prefilter must not reject cases the final title gate knows
    // how to evaluate, e.g. "Senior Product Designer" or "Engineer (AI)".
    // Keep the older explicit internship filter so this cannot widen a role
    // such as "Marketing Intern" to regular marketing openings.
    const legacy = () => role.replace(/\b(full|front|back)\s+(stack|end)\b/gi, "$1-$2")
      .split(/\s+/).map((t) => t.trim())
      .filter((t) => t.length >= 3 || ROLE_ACRONYMS.has(t.toLowerCase()));
    const toks = [...new Set(isInternshipTitle(role) || normalized.length === 0 ? legacy() : normalized)];
    if (!toks.length) continue;
    const key = toks.map((t) => t.toLowerCase()).sort().join(" ");
    if (seen.has(key)) continue;
    seen.add(key);
    groups.push(toks);
  }
  const lower = groups.map((g) => new Set(g.map((t) => t.toLowerCase())));
  const kept = groups.filter((g, i) => !lower.some((other, j) => j !== i && other.size < lower[i].size && [...other].every((t) => lower[i].has(t))));
  return kept.slice(0, max);
}

/** A title query is retrieval only. The same whole-token final gate still decides
 * whether a posting may be considered for an application. */
export function paidRoleTitleTokenGroups(roles: string[]) {
  const groups = new Map<string, string[]>();
  for (const role of roles) {
    const tokens = [...new Set(significantTokens(role))];
    // Honor the same internship intent, including "Stage" or "Intern" alone.
    if (isInternshipTitle(role)) tokens.push("#internship");
    if (tokens.length) groups.set([...new Set(tokens.map(roleTokenKey))].sort().join(" "), tokens);
  }
  const values = [...groups.values()];
  if (values.length > MAX_ROLE_GROUPS) return [...values.slice(0, MAX_ROLE_GROUPS - 1), ["#any-title"]];
  return values;
}

export const PAID_ROLE_PAGE = 200;
const PAID_ROLE_MAX_PAGES = 4;
export const PAID_ROLE_SCAN_MS = 8_000;
export async function collectPaidRoleMatches(
  fetchPage: (cursor: string | undefined, take: number) => Promise<{ id: string; title: string }[]>,
  roles: string[],
  deadline: number,
  now = Date.now,
) {
  const ids = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  let rejected = 0;
  let fetched = 0;
  for (let page = 0; page < PAID_ROLE_MAX_PAGES && now() < deadline; page++) {
    const rows = await fetchPage(cursor, PAID_ROLE_PAGE);
    fetched += rows.length;
    for (const row of rows) {
      if (!titleMatchesAnyRole(row.title, roles)) { rejected++; continue; }
      ids.add(row.id);
      if (ids.size >= PAID_ROLE_PAGE) return { ids: [...ids], rejected, fetched, incomplete: false };
    }
    if (rows.length < PAID_ROLE_PAGE) return { ids: [...ids], rejected, fetched, incomplete: false };
    const next = rows.at(-1)!.id;
    if (cursors.has(next)) break;
    cursors.add(next);
    cursor = next;
  }
  return { ids: [...ids], rejected, fetched, incomplete: true };
}
