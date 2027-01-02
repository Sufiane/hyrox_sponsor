-- CreateEnum
CREATE TYPE "race_result_source" AS ENUM ('MANUAL_PROOF', 'OFFICIAL_IMPORT');

-- AlterTable
ALTER TABLE "races" ADD COLUMN     "archived_at" TIMESTAMPTZ(3),
ADD COLUMN     "country" TEXT,
ADD COLUMN     "divisions" "race_division"[],
ADD COLUMN     "result_source" "race_result_source" NOT NULL DEFAULT 'MANUAL_PROOF',
ADD COLUMN     "venue" TEXT;
