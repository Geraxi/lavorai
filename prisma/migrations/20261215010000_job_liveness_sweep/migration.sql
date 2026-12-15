-- ADDITIVE ONLY (nullable columns, no defaults/rewrites, no indexes, no data changes).
-- Safe to run on the live table: each ADD COLUMN is a metadata-only change.
-- NOT applied automatically: run it on production BEFORE enabling the sweep
-- (the sweep checks that the columns exist and does nothing until they do).
-- Idempotent: re-running is a no-op.
--
-- Used only by the Adzuna liveness sweep (src/lib/adzuna-liveness-sweep*.ts).
-- schema.prisma is deliberately NOT changed: the sweep reads/writes these
-- columns with raw SQL, so deploying the code before the migration cannot break
-- any existing Prisma query that selects "Job" columns.

ALTER TABLE "Job"
  ADD COLUMN IF NOT EXISTS "livenessCheckedAt"    TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "livenessRetryAt"      TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "livenessUnknownCount" INTEGER;

-- Rollback (only if ever needed; nothing else reads these columns):
--   ALTER TABLE "Job" DROP COLUMN IF EXISTS "livenessCheckedAt",
--     DROP COLUMN IF EXISTS "livenessRetryAt", DROP COLUMN IF EXISTS "livenessUnknownCount";
