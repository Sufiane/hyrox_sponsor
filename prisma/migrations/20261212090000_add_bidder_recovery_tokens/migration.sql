-- CreateTable
CREATE TABLE "bidder_recovery_tokens" (
    "id" TEXT NOT NULL,
    "bidder_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bidder_recovery_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bidder_recovery_tokens_token_hash_key" ON "bidder_recovery_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "bidder_recovery_tokens_bidder_id_created_at_idx" ON "bidder_recovery_tokens"("bidder_id", "created_at");

-- AddForeignKey
ALTER TABLE "bidder_recovery_tokens" ADD CONSTRAINT "bidder_recovery_tokens_bidder_id_fkey" FOREIGN KEY ("bidder_id") REFERENCES "bidders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
