-- CreateTable
CREATE TABLE "plt_outbox" (
    "id" UUID NOT NULL,
    "type" VARCHAR(100) NOT NULL,
    "type_version" INTEGER NOT NULL,
    "aggregate_id" UUID NOT NULL,
    "partition_key" VARCHAR(100) NOT NULL,
    "payload" JSONB NOT NULL,
    "trace_id" VARCHAR(100),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" VARCHAR(500),

    CONSTRAINT "plt_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plt_idempotency_key" (
    "key" VARCHAR(100) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "status_code" INTEGER,
    "response_body" JSONB,
    "location" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "plt_idempotency_key_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "plt_outbox_published_at_created_at_idx" ON "plt_outbox"("published_at", "created_at");

-- CreateIndex
CREATE INDEX "plt_idempotency_key_expires_at_idx" ON "plt_idempotency_key"("expires_at");
