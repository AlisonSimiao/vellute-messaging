CREATE TABLE "idempotency_records" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "scope" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "responseCiphertext" BYTEA NOT NULL,
  "responseKeyId" TEXT NOT NULL,
  "responseStatus" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "idempotency_records_scope_key_key"
  ON "idempotency_records"("scope", "key");
CREATE INDEX "idempotency_records_expiresAt_idx"
  ON "idempotency_records"("expiresAt");
