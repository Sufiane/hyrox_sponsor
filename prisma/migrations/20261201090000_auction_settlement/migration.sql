ALTER TYPE "auction_outcome" ADD VALUE 'PAYMENT_PENDING';
ALTER TYPE "auction_outcome" ADD VALUE 'PAYMENT_FAILED';

ALTER TABLE "auctions" ADD COLUMN "settlement_claimed_at" TIMESTAMPTZ(3),
ADD COLUMN "settlement_attempts" INTEGER NOT NULL DEFAULT 0;
