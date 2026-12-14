import { Prisma } from "@prisma/client";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { logger } from "@/core/infrastructure/logging/logger";
import { sendTemplateMessage, type MetaTemplateParameter } from "@/core/infrastructure/meta/cloud-api";
import { openSecret } from "@/core/shared/security/secret-box";
import {
  messageRetryPolicy,
  nextAttemptAfter,
  shouldRetry,
} from "./retry";

type DbClient = Prisma.TransactionClient | ReturnType<typeof getPrisma>;

export interface SendTemplateCommand {
  tenantId: string;
  organizationId: string;
  connectionId?: string;
  to: string;
  templateName: string;
  templateLanguage: string;
  parameters: MetaTemplateParameter[];
  metadata?: Record<string, unknown>;
}

export type SendTemplateErrorCode =
  | "tenant_not_found"
  | "connection_not_found"
  | "connection_not_connected"
  | "connection_ambiguous"
  | "recipient_opted_out";

export class SendTemplateError extends Error {
  constructor(
    public readonly code: SendTemplateErrorCode,
    message: string,
  ) {
    super(message);
  }
}

function normalizeE164(value: string): string {
  return value.trim();
}

export async function createQueuedTemplateMessage(
  command: SendTemplateCommand,
  db: DbClient = getPrisma(),
) {
  const prisma = db;

  const tenant = await prisma.tenant.findFirst({
    where: { id: command.tenantId, organizationId: command.organizationId },
    select: { id: true, organizationId: true, status: true },
  });
  if (!tenant || tenant.status !== "ACTIVE") {
    throw new SendTemplateError("tenant_not_found", "Tenant was not found");
  }

  const connections = await prisma.whatsAppConnection.findMany({
    where: {
      organizationId: tenant.organizationId,
      ...(command.connectionId ? { id: command.connectionId } : {}),
    },
    select: { id: true, status: true },
    orderBy: { createdAt: "asc" },
  });

  const connection = command.connectionId
    ? connections[0]
    : connections.length === 1
      ? connections[0]
      : connections.find((c) => c.status === "CONNECTED") ?? connections[0];

  if (!connection) {
    throw new SendTemplateError("connection_not_found", "WhatsApp connection was not found");
  }
  if (!command.connectionId && connections.filter((c) => c.status === "CONNECTED").length > 1) {
    throw new SendTemplateError("connection_ambiguous", "connectionId is required when the organization has multiple connections");
  }
  if (connection.status !== "CONNECTED") {
    throw new SendTemplateError("connection_not_connected", "WhatsApp connection is not connected");
  }

  const to = normalizeE164(command.to);

  // Supressão vale para o número inteiro: STOP bloqueia todos os tenants da organização.
  const suppression = await prisma.channelSuppression.findUnique({
    where: {
      organizationId_phoneE164: {
        organizationId: tenant.organizationId,
        phoneE164: to,
      },
    },
    select: { id: true },
  });
  if (suppression) {
    throw new SendTemplateError("recipient_opted_out", "Recipient has opted out");
  }

  const contact = await prisma.contact.findUnique({
    where: { tenantId_phoneE164: { tenantId: tenant.id, phoneE164: to } },
    select: { optInStatus: true },
  });
  if (contact?.optInStatus === "OPTED_OUT") {
    throw new SendTemplateError("recipient_opted_out", "Recipient has opted out");
  }

  const message = await prisma.message.create({
    data: {
      tenantId: tenant.id,
      connectionId: connection.id,
      to,
      type: "TEMPLATE",
      templateName: command.templateName,
      templateLanguage: command.templateLanguage,
      payload: {
        template: {
          name: command.templateName,
          language: command.templateLanguage,
          parameters: command.parameters,
        },
      } as never,
      metadata: (command.metadata as never) ?? undefined,
      status: "QUEUED",
    },
    select: { id: true, status: true, createdAt: true },
  });

  return message;
}

export async function dispatchQueuedMessage(messageId: string): Promise<void> {
  const prisma = getPrisma();
  const claimed = await prisma.message.updateMany({
    where: { id: messageId, status: "QUEUED" },
    data: { status: "DISPATCHING" },
  });
  if (claimed.count !== 1) return;

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    include: {
      connection: {
        select: {
          id: true,
          phoneNumberId: true,
          status: true,
          accessTokenCiphertext: true,
          accessTokenKeyId: true,
        },
      },
    },
  });
  if (!message) {
    await prisma.message.updateMany({
      where: { id: messageId, status: "DISPATCHING" },
      data: { status: "FAILED", failedAt: new Date(), providerErrorCode: "dispatch_error", providerErrorTitle: "Mensagem não encontrada no dispatch" },
    });
    return;
  }

  const startedAt = new Date();
  const attemptNumber =
    (await prisma.messageAttempt.count({ where: { messageId: message.id } })) + 1;

  let result;
  try {
    if (message.connection.status !== "CONNECTED") {
      throw new Error("connection_not_connected");
    }
    const accessToken = openSecret(
      message.connection.accessTokenCiphertext,
      message.connection.accessTokenKeyId,
    );
    const payload = message.payload as {
      template?: { parameters?: MetaTemplateParameter[] };
    };
    result = await sendTemplateMessage({
      accessToken,
      phoneNumberId: message.connection.phoneNumberId,
      toE164: message.to,
      templateName: message.templateName ?? "",
      languageCode: message.templateLanguage ?? "pt_BR",
      parameters: payload.template?.parameters ?? [],
    });
  } catch (error) {
    const finishedAt = new Date();
    const policy = messageRetryPolicy();
    const retry = shouldRetry(true, attemptNumber, policy);
    const nextAttemptAt = retry ? nextAttemptAfter(attemptNumber, policy, finishedAt) : null;
    await prisma.messageAttempt.create({
      data: {
        messageId: message.id,
        attemptNumber,
        outcome: "UNKNOWN",
        providerCode: "dispatch_error",
        providerMessage: error instanceof Error ? error.name : "UnknownError",
        startedAt,
        finishedAt,
        durationMs: finishedAt.getTime() - startedAt.getTime(),
      },
    });
    await prisma.message.update({
      where: { id: message.id },
      data: {
        status: retry ? "QUEUED" : "FAILED",
        nextAttemptAt,
        failedAt: retry ? null : finishedAt,
        providerErrorCode: "dispatch_error",
        providerErrorTitle: "Falha interna ao enviar",
        providerErrorMessage: null,
      },
    });
    logger.error({ err: error, messageId: message.id, retry }, "message dispatch failed");
    return;
  }

  const finishedAt = new Date();
  const durationMs = finishedAt.getTime() - startedAt.getTime();
  const policy = messageRetryPolicy();

  if (result.ok) {
    await prisma.$transaction([
      prisma.messageAttempt.create({
        data: {
          messageId: message.id,
          attemptNumber,
          outcome: "SUCCESS",
          httpStatus: result.httpStatus,
          startedAt,
          finishedAt,
          durationMs,
        },
      }),
      prisma.message.update({
        where: { id: message.id },
        data: {
          status: "SENT",
          wamid: result.wamid,
          sentAt: finishedAt,
          nextAttemptAt: null,
          providerErrorCode: null,
          providerErrorTitle: null,
          providerErrorMessage: null,
        },
      }),
    ]);
    return;
  }

  const outcome = result.transient ? "TRANSIENT_ERROR" : "PERMANENT_ERROR";
  const retry = shouldRetry(result.transient, attemptNumber, policy);

  if (retry) {
    const nextAttemptAt = nextAttemptAfter(attemptNumber, policy, finishedAt);
    await prisma.$transaction([
      prisma.messageAttempt.create({
        data: {
          messageId: message.id,
          attemptNumber,
          outcome,
          httpStatus: result.httpStatus,
          providerCode: result.code,
          providerTitle: result.title,
          providerMessage: result.message,
          startedAt,
          finishedAt,
          durationMs,
        },
      }),
      prisma.message.update({
        where: { id: message.id },
        data: {
          status: "QUEUED",
          nextAttemptAt,
          providerErrorCode: result.code ?? null,
          providerErrorTitle: result.title ?? null,
          providerErrorMessage: result.message ?? null,
        },
      }),
    ]);
    logger.warn(
      {
        messageId: message.id,
        providerCode: result.code,
        httpStatus: result.httpStatus,
        attemptNumber,
        maxAttempts: policy.maxAttempts,
        nextAttemptAt: nextAttemptAt.toISOString(),
      },
      "message send will be retried",
    );
    return;
  }

  await prisma.$transaction([
    prisma.messageAttempt.create({
      data: {
        messageId: message.id,
        attemptNumber,
        outcome,
        httpStatus: result.httpStatus,
        providerCode: result.code,
        providerTitle: result.title,
        providerMessage: result.message,
        startedAt,
        finishedAt,
        durationMs,
      },
    }),
    prisma.message.update({
      where: { id: message.id },
      data: {
        status: "FAILED",
        failedAt: finishedAt,
        nextAttemptAt: null,
        providerErrorCode: result.code ?? null,
        providerErrorTitle: result.title ?? null,
        providerErrorMessage: result.message ?? null,
      },
    }),
  ]);
  logger.warn(
    {
      messageId: message.id,
      providerCode: result.code,
      httpStatus: result.httpStatus,
      attemptNumber,
      transient: result.transient,
    },
    "message send failed",
  );
}

export interface SweepResult {
  /** Mensagens presas em DISPATCHING devolvidas para a fila. */
  reclaimed: number;
  /** Mensagens despachadas nesta passagem. */
  dispatched: number;
}

function readSweepInteger(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;

  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Recupera mensagens presas e despacha as QUEUED vencidas.
 * Roda via cron interno; é idempotente porque cada dispatch reivindica a
 * mensagem com `updateMany` condicionado a `status = QUEUED`.
 */
export async function sweepMessages(
  now: Date = new Date(),
  batchSize: number = readSweepInteger("SWEEP_BATCH_SIZE", 25),
): Promise<SweepResult> {
  const prisma = getPrisma();
  const staleSeconds = readSweepInteger("MESSAGE_DISPATCH_STALE_SECONDS", 300);
  const staleCutoff = new Date(now.getTime() - staleSeconds * 1000);

  const reclaimed = await prisma.message.updateMany({
    where: { status: "DISPATCHING", updatedAt: { lt: staleCutoff } },
    data: { status: "QUEUED", nextAttemptAt: now },
  });

  if (reclaimed.count > 0) {
    logger.warn(
      { count: reclaimed.count, staleSeconds },
      "reclaimed stale dispatching messages",
    );
  }

  const due = await prisma.message.findMany({
    where: {
      status: "QUEUED",
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
    },
    orderBy: [
      { nextAttemptAt: { sort: "asc", nulls: "first" } },
      { createdAt: "asc" },
    ],
    take: batchSize,
    select: { id: true },
  });

  let dispatched = 0;
  for (const message of due) {
    try {
      await dispatchQueuedMessage(message.id);
      dispatched += 1;
    } catch (error) {
      logger.error({ err: error, messageId: message.id }, "sweep dispatch failed");
    }
  }

  return { reclaimed: reclaimed.count, dispatched };
}
