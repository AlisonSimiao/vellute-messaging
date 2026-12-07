CREATE TABLE "rate_limit_counters" (
  "key" TEXT NOT NULL,
  "windowStart" TIMESTAMPTZ(3) NOT NULL,
  "count" INTEGER NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "rate_limit_counters_pkey" PRIMARY KEY ("key", "windowStart")
);

CREATE INDEX "rate_limit_counters_expiresAt_idx"
  ON "rate_limit_counters"("expiresAt");
