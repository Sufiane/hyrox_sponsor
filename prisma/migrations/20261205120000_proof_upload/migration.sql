CREATE TYPE "proof_media_kind" AS ENUM ('PHOTO', 'VIDEO');

ALTER TABLE "sponsorship_proofs" RENAME COLUMN "media_url" TO "media_key";

ALTER TABLE "sponsorship_proofs"
  ADD COLUMN "media_kind" "proof_media_kind" NOT NULL DEFAULT 'PHOTO',
  ADD COLUMN "content_type" TEXT NOT NULL DEFAULT 'image/jpeg',
  ADD COLUMN "size_bytes" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "rejection_reason" TEXT;

ALTER TABLE "sponsorship_proofs"
  ALTER COLUMN "media_kind" DROP DEFAULT,
  ALTER COLUMN "content_type" DROP DEFAULT,
  ALTER COLUMN "size_bytes" DROP DEFAULT;

CREATE INDEX "sponsorship_proofs_review_status_submitted_at_idx" ON "sponsorship_proofs"("review_status", "submitted_at");
