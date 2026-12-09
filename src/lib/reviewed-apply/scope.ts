// Reuse the catalogue-wide test-job exclusion and send fences.
export const PILOT_SOURCE = "ats_test";
export const PILOT_APP_STATUS = "reviewed_apply_fixture";
export const PILOT_JOB_ID = "87024001";
export const PILOT_JOB_URL = `https://boards.greenhouse.io/lavorai-synthetic-fixture/jobs/${PILOT_JOB_ID}`;
export const PILOT_POST_URL = `${PILOT_JOB_URL}/applications`;
export const PILOT_QUESTION = "Do you require sponsorship to work in Italy?";
export const PILOT_OPTIONS = ["Yes", "No"] as const;
export const PILOT_APPROVAL_MS = 15 * 60_000;
export const PILOT_DAILY_CAP = 1;

export function localPilotDb(url: string | undefined): boolean {
  try {
    const u = new URL(url ?? "");
    const limits = u.searchParams.getAll("connection_limit");
    const schemas = u.searchParams.getAll("schema");
    return (u.protocol === "postgresql:" || u.protocol === "postgres:") &&
      (u.hostname === "127.0.0.1" || u.hostname === "[::1]") &&
      /^\/lavorai_approved_pilot(?:_[a-z0-9]+)?$/.test(u.pathname) && !u.hash &&
      // Disallow socket/host overrides in the PostgreSQL query string.
      [...u.searchParams.keys()].every(key => ["connection_limit", "schema"].includes(key)) &&
      limits.length <= 1 && limits.every(value => /^[1-9]\d{0,2}$/.test(value)) &&
      schemas.length <= 1 && schemas.every(value => value === "public");
  } catch { return false; }
}

export function pilotEnabled(env = process.env): boolean {
  return env.APPROVED_APPLY_PILOT === "true" && (env.NODE_ENV === "development" || env.NODE_ENV === "test") &&
    !env.VERCEL && !env.RAILWAY_ENVIRONMENT && env.CANARY_DEBUG !== "1" &&
    localPilotDb(env.DATABASE_URL) && localPilotDb(env.DIRECT_URL);
}

export function pilotStopped(env = process.env): boolean {
  const paused = env.APPLICATIONS_PAUSED?.trim().toLowerCase();
  return !pilotEnabled(env) || (!!paused && paused !== "false") || env.APPROVED_APPLY_PILOT_STOP === "true";
}

export function syntheticEmail(email: string): boolean {
  return /^pilot-[a-z0-9-]+@example\.invalid$/.test(email);
}
