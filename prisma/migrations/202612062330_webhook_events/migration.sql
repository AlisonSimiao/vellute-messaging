CREATE TYPE "WebhookEventStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'FAILED', 'IGNORED');

CREATE TABLE "webhook_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "provider" TEXT NOT NULL DEFAULT 'META',
  "dedupeKey" TEXT NOT NULL,
  "objectType" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "signatureValid" BOOLEAN NOT NULL DEFAULT true,
  "status" "WebhookEventStatus" NOT NULL DEFAULT 'RECEIVED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),

  CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "webhook_events_dedupeKey_key"
  ON "webhook_events"("dedupeKey");

CREATE INDEX "webhook_events_status_receivedAt_idx"
  ON "webhook_events"("status", "receivedAt");
