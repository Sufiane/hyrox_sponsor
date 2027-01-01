ALTER TABLE "bidders"
  ADD COLUMN "banned_at" TIMESTAMPTZ(3),
  ADD COLUMN "ban_expires_at" TIMESTAMPTZ(3),
  ADD COLUMN "ban_reason" TEXT;

CREATE TABLE "bidder_strikes" (
  "id" TEXT NOT NULL,
  "bidder_id" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "triggering_auction_id" TEXT,
  "reversed_at" TIMESTAMPTZ(3),
  "reversed_by" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bidder_strikes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "bidder_strikes_bidder_id_triggering_auction_id_key"
  ON "bidder_strikes"("bidder_id", "triggering_auction_id");
CREATE INDEX "bidder_strikes_bidder_id_created_at_idx" ON "bidder_strikes"("bidder_id", "created_at");

ALTER TABLE "bidder_strikes"
  ADD CONSTRAINT "bidder_strikes_bidder_id_fkey" FOREIGN KEY ("bidder_id") REFERENCES "bidders"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bidder_strikes"
  ADD CONSTRAINT "bidder_strikes_triggering_auction_id_fkey" FOREIGN KEY ("triggering_auction_id")
  REFERENCES "auctions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
