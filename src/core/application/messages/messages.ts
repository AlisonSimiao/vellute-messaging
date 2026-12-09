import { Prisma } from "@prisma/client";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { logger } from "@/core/infrastructure/logging/logger";
import { sendTemplateMessage, type MetaTemplateParameter } from "@/core/infrastructure/meta/cloud-api";
import { openSecret } from "@/core/shared/security/secret-box";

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
    select: { id: true, status: true },
  });
  if (!tenant || tenant.status !== "ACTIVE") {
    throw new SendTemplateError("tenant_not_found", "Tenant was not found");
  }

  const connections = await prisma.whatsAppConnection.findMany({
    where: {
      tenantId: tenant.id,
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
    throw new SendTemplateError("connection_ambiguous", "connectionId is required when the tenant has multiple connections");
  }
  if (connection.status !== "CONNECTED") {
    throw new SendTemplateError("connection_not_connected", "WhatsApp connection is not connected");
  }

  const to = normalizeE164(command.to);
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
        status: "FAILED",
        failedAt: finishedAt,
        providerErrorCode: "dispatch_error",
        providerErrorTitle: "Falha interna ao enviar",
        providerErrorMessage: null,
      },
    });
    logger.error({ err: error, messageId: message.id }, "message dispatch failed");
    return;
  }

  const finishedAt = new Date();
  const durationMs = finishedAt.getTime() - startedAt.getTime();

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
          providerErrorCode: null,
          providerErrorTitle: null,
          providerErrorMessage: null,
        },
      }),
    ]);
    return;
  }

  const outcome = result.transient ? "TRANSIENT_ERROR" : "PERMANENT_ERROR";
  // Sem fila/retry automático ainda: falhas transitórias ficam FAILED por enquanto.
  // A Fase 5 completa vai trocar isso por re-enfileiramento com backoff.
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
        providerErrorCode: result.code ?? null,
        providerErrorTitle: result.title ?? null,
        providerErrorMessage: result.message ?? null,
      },
    }),
  ]);
  logger.warn(
    { messageId: message.id, providerCode: result.code, httpStatus: result.httpStatus, transient: result.transient },
    "message send failed",
  );
}
