import { NextResponse, type NextRequest } from "next/server";
import { syncAtsJobs } from "@/lib/scrapers/sync-jobs";
import { syncProtectedCategoryJobs } from "@/lib/protected-category-sync";
import { maybeRefreshRecruiteeCatalogue } from "@/lib/recruitee-catalogue-refresh";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const maxDuration = 300; // 5 min max per Vercel hobby

/**
 * Vercel Cron / GitHub Actions entry point (sync-jobs also runs every 2h via
 * Actions because Hobby Vercel crons are unreliable for sub-daily paths).
 * Auth: Vercel Cron manda header "authorization: Bearer <CRON_SECRET>" se
 * impostato. In alternativa accetta anche X-Admin-Key (run manuale).
 *
 * After the board sync, a bounded Recruitee catalogue refresh runs when
 * RECRUITEE_CATALOGUE_REFRESH_ENABLED=true so open forms get classified even
 * if /api/cron/recruitee-catalogue itself is never invoked.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const adminKey = process.env.ADMIN_SYNC_KEY;
  const auth = request.headers.get("authorization");
  const xAdmin = request.headers.get("x-admin-key");

  const authorized =
    (cronSecret && auth === `Bearer ${cronSecret}`) ||
    (adminKey && xAdmin === adminKey);

  if (!authorized) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const t0 = Date.now();
  try {
    const result = await syncAtsJobs();
    // Categorie protette (L. 68/99): ricerca dedicata su Adzuna (Italia) e
    // marcatura di tutti gli annunci in pool che lo dichiarano nel testo.
    const protectedStats = await syncProtectedCategoryJobs().catch((err) => {
      console.warn("[cron/sync-jobs] protected-category sweep failed", err);
      return null;
    });
    const remainingMs = Math.max(0, 280_000 - (Date.now() - t0));
    const catalogue = await maybeRefreshRecruiteeCatalogue(prisma, {
      budgetMs: Math.min(remainingMs, 90_000),
      limit: 80,
    });
    const ms = Date.now() - t0;
    console.log(`[cron/sync-jobs] ${ms}ms`, result, catalogue ? { catalogue } : "");
    return NextResponse.json({ ok: true, ms, ...result, protectedCategory: protectedStats, catalogue });
  } catch (err) {
    console.error("[cron/sync-jobs]", err);
    return NextResponse.json(
      { error: "internal", message: err instanceof Error ? err.message : "Errore" },
      { status: 500 },
    );
  }
}
