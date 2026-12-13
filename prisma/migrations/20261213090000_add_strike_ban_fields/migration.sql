ALTER TABLE "athletes"
  ADD COLUMN "banned_at" TIMESTAMPTZ(3),
  ADD COLUMN "ban_reason" TEXT;

ALTER TABLE "strikes"
  ADD COLUMN "reversed_at" TIMESTAMPTZ(3),
  ADD COLUMN "reversed_by" TEXT;

DROP INDEX "strikes_triggering_auction_id_idx";

CREATE UNIQUE INDEX "strikes_triggering_auction_id_key" ON "strikes"("triggering_auction_id");

UPDATE "athletes"
SET "strike_count" = (
  SELECT count(*)
  FROM "strikes"
  WHERE "strikes"."athlete_id" = "athletes"."id"
    AND ("strikes"."excluded_from_count" IS NULL OR "strikes"."excluded_from_count" = false)
);

UPDATE "athletes"
SET "is_banned" = true, "banned_at" = now(), "ban_reason" = 'strike_limit'
WHERE "strike_count" >= 3 AND "is_banned" = false;
