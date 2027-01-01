-- CreateEnum
CREATE TYPE "notification_category" AS ENUM ('OUTBID', 'REMINDERS');

-- CreateTable
CREATE TABLE "email_opt_outs" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "category" "notification_category" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_opt_outs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "email_opt_outs_email_category_key" ON "email_opt_outs"("email", "category");
