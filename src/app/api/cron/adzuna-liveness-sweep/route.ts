import { NextResponse, type NextRequest } from "next/server";
import { deployedAppVersion } from "@/lib/deployed-version";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Vercel Cron (every 10 min). Closes dead Adzuna listings in small, polite
 * batches (see src/lib/adzuna-liveness-sweep.ts for the rules and env vars).
 * Off unless ADZUNA_SWEEP_ENABLED=true; does nothing until the additive
 * migration 20261215010000_job_liveness_sweep has been applied.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const { runAdzunaLivenessSweep } = await import("@/lib/adzuna-liveness-sweep-store");
    const summary = await runAdzunaLivenessSweep();
    console.log("[cron/adzuna-liveness-sweep]", JSON.stringify(summary));
    return NextResponse.json({ ...summary, deployedVersion: deployedAppVersion() });
  } catch (err) {
    console.error("[cron/adzuna-liveness-sweep] failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "sweep_failed" }, { status: 500 });
  }
}
