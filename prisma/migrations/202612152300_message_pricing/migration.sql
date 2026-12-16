-- Cobrança informada pela Meta no webhook de status (objeto `pricing`).
-- Nulo = a Meta ainda não informou (ou a mensagem falhou antes de ser cobrável).
ALTER TABLE "messages" ADD COLUMN "pricingBillable" BOOLEAN;
ALTER TABLE "messages" ADD COLUMN "pricingCategory" TEXT;
ALTER TABLE "messages" ADD COLUMN "pricingModel" TEXT;
ALTER TABLE "messages" ADD COLUMN "pricingType" TEXT;
