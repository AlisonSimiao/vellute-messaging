CREATE TYPE "ConnectionStatus" AS ENUM ('PENDING', 'CONNECTED', 'RESTRICTED', 'DISCONNECTED', 'ERROR');
CREATE TYPE "OptInStatus" AS ENUM ('OPTED_IN', 'OPTED_OUT', 'UNKNOWN');
CREATE TYPE "OptInSource" AS ENUM ('CONSUMER_ASSERTED', 'WHATSAPP_REPLY', 'MANUAL');

CREATE TABLE "whatsapp_connections" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenantId" UUID NOT NULL,
  "wabaId" TEXT NOT NULL,
  "phoneNumberId" TEXT NOT NULL,
  "businessId" TEXT,
  "displayPhoneNumber" TEXT NOT NULL,
  "verifiedName" TEXT,
  "status" "ConnectionStatus" NOT NULL DEFAULT 'PENDING',
  "accessTokenCiphertext" BYTEA NOT NULL,
  "accessTokenKeyId" TEXT NOT NULL,
  "tokenExpiresAt" TIMESTAMP(3),
  "registeredAt" TIMESTAMP(3),
  "qualityRating" TEXT,
  "messagingLimit" TEXT,
  "lastSyncedAt" TIMESTAMP(3),
  "lastErrorCode" TEXT,
  "lastErrorTitle" TEXT,
  "disconnectedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "whatsapp_connections_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "whatsapp_connections_tenantId_phoneNumberId_key"
  ON "whatsapp_connections"("tenantId", "phoneNumberId");

CREATE INDEX "whatsapp_connections_phoneNumberId_idx"
  ON "whatsapp_connections"("phoneNumberId");

CREATE INDEX "whatsapp_connections_tenantId_status_idx"
  ON "whatsapp_connections"("tenantId", "status");

ALTER TABLE "whatsapp_connections"
  ADD CONSTRAINT "whatsapp_connections_tenantId_fkey"
  FOREIGN KEY ("tenantId")
  REFERENCES "tenants"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "contacts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenantId" UUID NOT NULL,
  "phoneE164" TEXT NOT NULL,
  "optInStatus" "OptInStatus" NOT NULL DEFAULT 'UNKNOWN',
  "optInSource" "OptInSource",
  "optInAt" TIMESTAMP(3),
  "optOutAt" TIMESTAMP(3),
  "lastInboundAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "contacts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "contacts_tenantId_phoneE164_key"
  ON "contacts"("tenantId", "phoneE164");

CREATE INDEX "contacts_tenantId_optInStatus_idx"
  ON "contacts"("tenantId", "optInStatus");

ALTER TABLE "contacts"
  ADD CONSTRAINT "contacts_tenantId_fkey"
  FOREIGN KEY ("tenantId")
  REFERENCES "tenants"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
