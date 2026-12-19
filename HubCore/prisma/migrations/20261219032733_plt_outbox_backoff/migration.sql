-- DropIndex
DROP INDEX "plt_outbox_published_at_created_at_idx";

-- AlterTable
ALTER TABLE "plt_outbox" ADD COLUMN     "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "plt_outbox_published_at_next_attempt_at_created_at_idx" ON "plt_outbox"("published_at", "next_attempt_at", "created_at");
