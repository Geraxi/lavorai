import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";

export const runtime = "nodejs";

/**
 * Marks the first-run product tour as seen for the current user.
 * Called by <ProductTour> when the tour is finished or skipped, so it does not
 * re-appear on this user's other devices. localStorage is the local fail-safe.
 */
export async function POST() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { productTourSeenAt: new Date() },
  });
  return NextResponse.json({ ok: true });
}
