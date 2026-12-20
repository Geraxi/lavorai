-- Additive only: cross-device "seen" flag for the first-run product tour.
ALTER TABLE "User" ADD COLUMN "productTourSeenAt" TIMESTAMP(3);
