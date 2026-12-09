-- Texto do erro devolvido pela Meta no webhook de status (além do código).
ALTER TABLE "messages" ADD COLUMN "providerErrorMessage" TEXT;
