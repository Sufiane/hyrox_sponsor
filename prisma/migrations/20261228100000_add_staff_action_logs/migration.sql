-- CreateTable
CREATE TABLE "staff_action_logs" (
    "id" TEXT NOT NULL,
    "staff_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "detail" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_action_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "staff_action_logs_staff_id_created_at_idx" ON "staff_action_logs"("staff_id", "created_at");

-- CreateIndex
CREATE INDEX "staff_action_logs_target_type_target_id_idx" ON "staff_action_logs"("target_type", "target_id");

-- AddForeignKey
ALTER TABLE "staff_action_logs" ADD CONSTRAINT "staff_action_logs_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff_members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
