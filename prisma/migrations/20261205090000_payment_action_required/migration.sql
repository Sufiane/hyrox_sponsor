ALTER TYPE "auction_outcome" ADD VALUE 'PAYMENT_ACTION_REQUIRED';

ALTER TABLE "auctions" ADD COLUMN "payment_action_deadline_at" TIMESTAMPTZ(3),
ADD COLUMN "payment_action_intent_id" TEXT;
