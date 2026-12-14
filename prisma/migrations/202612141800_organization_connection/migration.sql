BEGIN;

-- ADR-0018: o número é do Vellute e é compartilhado por todos os tenants da
-- organização. A conexão deixa de pertencer ao tenant.
--
-- Esta migração é a FASE 1 (compatível com o código antigo):
--   * cria `organizationId` e preenche a partir do tenant da conexão;
--   * mantém `tenantId` (agora opcional) para o código que ainda está no ar
--     poder continuar lendo e escrevendo durante o deploy;
--   * cria `channel_suppressions` e importa os opt-outs já existentes.
--
-- A remoção definitiva de `tenantId` está em 202612141900 (FASE 2) e só deve
-- rodar depois que o código novo estiver em produção.

ALTER TABLE "whatsapp_connections" ADD COLUMN "organizationId" UUID;

UPDATE "whatsapp_connections" c
SET "organizationId" = t."organizationId"
FROM "tenants" t
WHERE t."id" = c."tenantId";

ALTER TABLE "whatsapp_connections" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "whatsapp_connections" ALTER COLUMN "tenantId" DROP NOT NULL;

CREATE UNIQUE INDEX "whatsapp_connections_organizationId_phoneNumberId_key"
  ON "whatsapp_connections"("organizationId", "phoneNumberId");

CREATE INDEX "whatsapp_connections_organizationId_status_idx"
  ON "whatsapp_connections"("organizationId", "status");

ALTER TABLE "whatsapp_connections"
  ADD CONSTRAINT "whatsapp_connections_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Supressão de canal por número. STOP bloqueia o número inteiro, inclusive
-- para contatos que venham a ser criados depois.
CREATE TABLE "channel_suppressions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "phoneE164" TEXT NOT NULL,
  "source" "OptInSource" NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "channel_suppressions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "channel_suppressions_organizationId_phoneE164_key"
  ON "channel_suppressions"("organizationId", "phoneE164");

ALTER TABLE "channel_suppressions"
  ADD CONSTRAINT "channel_suppressions_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Contatos já opt-out viram supressão de canal para não perder o STOP existente.
INSERT INTO "channel_suppressions" ("organizationId", "phoneE164", "source", "reason", "updatedAt")
SELECT DISTINCT
  t."organizationId",
  c."phoneE164",
  'WHATSAPP_REPLY'::"OptInSource",
  'Backfill de opt-out anterior à supressão por organização',
  CURRENT_TIMESTAMP
FROM "contacts" c
JOIN "tenants" t ON t."id" = c."tenantId"
WHERE c."optInStatus" = 'OPTED_OUT'
ON CONFLICT ("organizationId", "phoneE164") DO NOTHING;

COMMIT;
