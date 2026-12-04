ALTER TYPE "bid_status" ADD VALUE 'PAYMENT_FAILED';

ALTER TABLE "bids" ADD COLUMN "fallback_consent_version" TEXT;

-- Prisma cannot express a partial unique index
CREATE UNIQUE INDEX "bids_one_won_per_auction" ON "bids"("auction_id") WHERE "status" = 'WON';
