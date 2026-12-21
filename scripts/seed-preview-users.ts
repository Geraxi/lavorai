/**
 * LOCAL PREVIEW ONLY — seeds two users into the disposable Docker Postgres to
 * demonstrate the value-first activation gate. Not for production. Both users
 * are verified + pro + active subscription so the billing gates pass; they
 * differ ONLY in onboardedAt, isolating the onboarding gate.
 *
 *   incomplete@local.test → onboardedAt null  → gate routes to /onboarding
 *   ready@local.test      → onboardedAt set   → gate allows the app
 *
 * Password for both: preview123
 */
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/db";

async function main() {
  const passwordHash = await bcrypt.hash("preview123", 10);
  const now = new Date();
  const base = {
    passwordHash,
    emailVerified: now,
    tier: "pro",
    subscriptionStatus: "active",
    privacyConsentAt: now,
  };

  const incomplete = await prisma.user.upsert({
    where: { email: "incomplete@local.test" },
    update: { ...base, onboardedAt: null },
    create: { email: "incomplete@local.test", name: "Ivana Incompleta", ...base, onboardedAt: null },
  });

  const ready = await prisma.user.upsert({
    where: { email: "ready@local.test" },
    update: { ...base, onboardedAt: now, seniority: "mid", englishLevel: "b2", noticePeriod: "1m" },
    create: {
      email: "ready@local.test", name: "Rosa Pronta", ...base,
      onboardedAt: now, seniority: "mid", englishLevel: "b2", noticePeriod: "1m",
    },
  });

  console.log("Seeded preview users:");
  console.log(`  incomplete  ${incomplete.email}  onboardedAt=${incomplete.onboardedAt}`);
  console.log(`  ready       ${ready.email}  onboardedAt=${ready.onboardedAt}`);
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
