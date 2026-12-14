BEGIN;

-- ADR-0018, FASE 2: remove o vínculo da conexão com o tenant.
--
-- Só rode depois que o código que usa `organizationId` estiver em produção.
-- Enquanto a FASE 1 (202612141800) está aplicada, o código antigo continua
-- funcionando porque `tenantId` segue existindo (opcional).

ALTER TABLE "whatsapp_connections" DROP CONSTRAINT "whatsapp_connections_tenantId_fkey";

DROP INDEX "whatsapp_connections_tenantId_phoneNumberId_key";
DROP INDEX "whatsapp_connections_tenantId_status_idx";

ALTER TABLE "whatsapp_connections" DROP COLUMN "tenantId";

COMMIT;
