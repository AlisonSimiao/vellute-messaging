-- Retentativa de envio: momento da próxima tentativa (null = imediata).
ALTER TABLE "messages" ADD COLUMN "nextAttemptAt" TIMESTAMP(3);

-- Sweep consulta mensagens QUEUED vencidas por data.
CREATE INDEX "messages_status_nextAttemptAt_idx" ON "messages"("status", "nextAttemptAt");
