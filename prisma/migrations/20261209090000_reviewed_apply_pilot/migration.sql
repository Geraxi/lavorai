CREATE TABLE "ReviewedApplyPilot" (
  "id" TEXT PRIMARY KEY,
  "applicationId" TEXT NOT NULL UNIQUE REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision" > 0),
  "state" TEXT NOT NULL DEFAULT 'draft' CHECK ("state" IN ('draft','approved','claimed','transmitting','submitted','needs_user_input','blocked','expired','duplicate','failed')),
  "digest" TEXT NOT NULL,
  "encryptedDraft" TEXT NOT NULL,
  "approvedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "claimToken" TEXT,
  "claimedAt" TIMESTAMP(3),
  "transmitAt" TIMESTAMP(3),
  "submittedAt" TIMESTAMP(3),
  "receiptId" TEXT,
  "failure" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CHECK ("state" <> 'submitted' OR ("submittedAt" IS NOT NULL AND "receiptId" IS NOT NULL AND "receiptId" LIKE 'fixture-%' AND "transmitAt" IS NOT NULL)),
  CHECK ("state" NOT IN ('approved','claimed','transmitting','submitted') OR ("approvedAt" IS NOT NULL AND "expiresAt" IS NOT NULL AND "expiresAt" > "approvedAt"))
);
CREATE INDEX "ReviewedApplyPilot_state_approvedAt_idx" ON "ReviewedApplyPilot"("state","approvedAt");
CREATE TABLE "ReviewedApplyPilotEvent" (
  "id" TEXT PRIMARY KEY,
  "pilotId" TEXT NOT NULL REFERENCES "ReviewedApplyPilot"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "kind" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ReviewedApplyPilotEvent_pilotId_createdAt_idx" ON "ReviewedApplyPilotEvent"("pilotId","createdAt");
