-- AlterTable
ALTER TABLE "auctions" ADD COLUMN "paid_out_at" TIMESTAMPTZ(3),
ADD COLUMN "payout_attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "payout_claimed_at" TIMESTAMPTZ(3),
ADD COLUMN "stripe_transfer_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "auctions_stripe_transfer_id_key" ON "auctions"("stripe_transfer_id");
