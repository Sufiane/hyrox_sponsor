ALTER TABLE "auctions"
  ADD COLUMN "expiry_claimed_at" TIMESTAMPTZ(3),
  ADD COLUMN "expiry_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "proof_reminder_sent_at" TIMESTAMPTZ(3);
