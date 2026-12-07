-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('QUEUED', 'DISPATCHING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'CANCELED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "MessageType" AS ENUM ('TEMPLATE');

-- CreateEnum
CREATE TYPE "MessageAttemptOutcome" AS ENUM ('SUCCESS', 'TRANSIENT_ERROR', 'PERMANENT_ERROR', 'UNKNOWN');

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "connectionId" UUID NOT NULL,
    "to" TEXT NOT NULL,
    "type" "MessageType" NOT NULL DEFAULT 'TEMPLATE',
    "templateName" TEXT,
    "templateLanguage" TEXT,
    "payload" JSONB NOT NULL,
    "metadata" JSONB,
    "status" "MessageStatus" NOT NULL DEFAULT 'QUEUED',
    "wamid" TEXT,
    "providerErrorCode" TEXT,
    "providerErrorTitle" TEXT,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "canceledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_attempts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "messageId" UUID NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "outcome" "MessageAttemptOutcome" NOT NULL,
    "httpStatus" INTEGER,
    "providerCode" TEXT,
    "providerTitle" TEXT,
    "providerMessage" TEXT,
    "requestId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "durationMs" INTEGER,

    CONSTRAINT "message_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "messages_tenantId_createdAt_idx" ON "messages"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "messages_tenantId_status_createdAt_idx" ON "messages"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "messages_connectionId_createdAt_idx" ON "messages"("connectionId", "createdAt");

-- CreateIndex
CREATE INDEX "messages_wamid_idx" ON "messages"("wamid");

-- CreateIndex
CREATE INDEX "message_attempts_messageId_startedAt_idx" ON "message_attempts"("messageId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "message_attempts_messageId_attemptNumber_key" ON "message_attempts"("messageId", "attemptNumber");

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "whatsapp_connections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_attempts" ADD CONSTRAINT "message_attempts_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
