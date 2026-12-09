CREATE TABLE "ReviewedMailQuota" (
  "account" TEXT PRIMARY KEY,
  "sampledAt" TIMESTAMP(3) NOT NULL,
  "dailyUsed" INTEGER NOT NULL CHECK ("dailyUsed" >= 0),
  "dailyLimit" INTEGER CHECK ("dailyLimit" > 0),
  "dailyResetsAt" TIMESTAMP(3) NOT NULL,
  "monthlyUsed" INTEGER NOT NULL CHECK ("monthlyUsed" >= 0),
  "monthlyLimit" INTEGER CHECK ("monthlyLimit" > 0),
  "monthlyResetsAt" TIMESTAMP(3) NOT NULL,
  "rateLimit" INTEGER NOT NULL CHECK ("rateLimit" > 0),
  "nextStartAt" TIMESTAMP(3),
  "inFlightId" TEXT,
  "inFlightUntil" TIMESTAMP(3),
  CHECK ("dailyResetsAt" > "sampledAt" AND "monthlyResetsAt" > "sampledAt"),
  CHECK (("inFlightId" IS NULL) = ("inFlightUntil" IS NULL))
);
CREATE TABLE "ReviewedMailOutbox" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "account" TEXT NOT NULL,
  "dedupeKey" TEXT NOT NULL UNIQUE,
  "eventRef" TEXT NOT NULL,
  "template" TEXT NOT NULL,
  "priority" INTEGER NOT NULL CHECK ("priority" IN (0, 1)),
  "encryptedData" TEXT,
  "state" TEXT NOT NULL DEFAULT 'queued' CHECK ("state" IN ('queued','dispatching','accepted','failed','uncertain','expired')),
  "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts" BETWEEN 0 AND 3),
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "acceptedAt" TIMESTAMP(3),
  "providerId" TEXT,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CHECK ("state" <> 'accepted' OR ("acceptedAt" IS NOT NULL AND "providerId" IS NOT NULL)),
  CHECK (("state" IN ('queued','dispatching')) = ("encryptedData" IS NOT NULL))
);
CREATE INDEX "ReviewedMailOutbox_account_state_priority_nextAttemptAt_idx" ON "ReviewedMailOutbox"("account","state","priority","nextAttemptAt");
CREATE INDEX "ReviewedMailOutbox_account_template_eventRef_idx" ON "ReviewedMailOutbox"("account","template","eventRef");
CREATE TABLE "ReviewedMailAttempt" (
  "id" TEXT PRIMARY KEY,
  "account" TEXT NOT NULL,
  "outboxId" TEXT NOT NULL,
  "ordinal" INTEGER NOT NULL CHECK ("ordinal" BETWEEN 1 AND 3),
  "reservedAt" TIMESTAMP(3) NOT NULL,
  "outcome" TEXT NOT NULL CHECK ("outcome" IN ('reserved','accepted','rejected','limited','uncertain','cancelled')),
  "settledAt" TIMESTAMP(3),
  CHECK (("outcome" = 'reserved') = ("settledAt" IS NULL)),
  UNIQUE("outboxId","ordinal")
);
CREATE INDEX "ReviewedMailAttempt_account_reservedAt_idx" ON "ReviewedMailAttempt"("account","reservedAt");
