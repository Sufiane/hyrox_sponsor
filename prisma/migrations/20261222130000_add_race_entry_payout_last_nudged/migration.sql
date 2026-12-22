-- AlterTable
ALTER TABLE "race_entries" ADD COLUMN "payout_last_nudged_at" TIMESTAMPTZ(3),
ADD COLUMN "payout_last_nudged_by" TEXT;
