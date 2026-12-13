DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM trust_score_events) THEN
    RAISE EXCEPTION 'trust_score_events not empty';
  END IF;
END $$;

DROP TABLE "trust_score_events";

ALTER TABLE "athletes" DROP COLUMN "trust_score";
