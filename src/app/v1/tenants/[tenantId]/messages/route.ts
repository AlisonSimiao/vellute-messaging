import { after } from "next/server";
import { z } from "zod";
import { executeIdempotently } from "@/core/application/idempotency/execute-idempotently";
import {
  createQueuedTemplateMessage,
  dispatchQueuedMessage,
  SendTemplateError,
} from "@/core/application/messages/messages";
import { enforceOrganizationRateLimit } from "@/core/application/rate-limit/rate-limit";
import { authorizeOrganization } from "@/core/application/security/auth";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { logger } from "@/core/infrastructure/logging/logger";
import { problem } from "@/core/shared/http/problem";
import {
  parseJson,
  readRequestBody,
  requireIdempotencyKey,
} from "@/core/shared/http/request";

const templateParameterSchema = z
  .object({
    type: z.enum(["header", "body", "button"]),
    name: z.string().trim().min(1).max(128).optional(),
    index: z.number().int().min(1).optional(),
    value: z.string().max(1024),
  })
  .strict();

const sendMessageSchema = z
  .object({
    connectionId: z.string().uuid().optional(),
    to: z.string().regex(/^\+[1-9]\d{7,14}$/),
    type: z.literal("template"),
    template: z
      .object({
        name: z.string().trim().min(1).max(512),
        language: z.string().trim().min(2).max(32),
        parameters: z.array(templateParameterSchema).max(64).default([]),
      })
      .strict(),
    metadata: z.record(z.string(), z.json()).optional(),
  })
  .strict();

function mapSendError(error: SendTemplateError): Response {
  switch (error.code) {
    case "tenant_not_found":
      return problem(404, "not_found", "Tenant was not found");
    case "connection_not_found":
      return problem(404, "not_found", "WhatsApp connection was not found");
    case "connection_not_connected":
      return problem(422, "connection_not_connected", "WhatsApp connection is not connected");
    case "connection_ambiguous":
      return problem(422, "connection_ambiguous", "connectionId is required when the organization has multiple connections");
    case "recipient_opted_out":
      return problem(422, "recipient_opted_out", "Recipient has opted out");
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ tenantId: string }> },
) {
  const bodyResult = await readRequestBody(request);
  if ("response" in bodyResult) return bodyResult.response;

  const auth = await authorizeOrganization(request, bodyResult.body);
  if (auth instanceof Response) return auth;

  const { tenantId } = await context.params;
  if (!z.string().uuid().safeParse(tenantId).success) {
    return problem(404, "not_found", "Tenant was not found");
  }

  const rateLimit = await enforceOrganizationRateLimit(auth.organizationId, tenantId);
  if (rateLimit) return rateLimit;

  const idempotencyKey = requireIdempotencyKey(request);
  if (idempotencyKey instanceof Response) return idempotencyKey;

  const parsed = parseJson(bodyResult.body, sendMessageSchema);
  if ("response" in parsed) return parsed.response;

  const result = await executeIdempotently(
    `org:${auth.organizationId}:tenant:${tenantId}:messages`,
    idempotencyKey,
    bodyResult.body,
    async (transaction) => {
      try {
        const message = await createQueuedTemplateMessage({
          tenantId,
          organizationId: auth.organizationId,
          connectionId: parsed.data.connectionId,
          to: parsed.data.to,
          templateName: parsed.data.template.name,
          templateLanguage: parsed.data.template.language,
          parameters: parsed.data.template.parameters,
          metadata: parsed.data.metadata as Record<string, unknown> | undefined,
        }, transaction);

        return {
          status: 202,
          body: {
            messageId: message.id,
            status: message.status.toLowerCase(),
            createdAt: message.createdAt.toISOString(),
          },
        };
      } catch (error) {
        if (error instanceof SendTemplateError) {
          const response = mapSendError(error);
          const body = await response.clone().json().catch(() => ({ type: "about:blank", title: "Error" }));
          return { status: response.status, body };
        }
        logger.error(
          { errorName: error instanceof Error ? error.name : "UnknownError" },
          "message accept failed",
        );
        return {
          status: 503,
          body: { type: "about:blank", title: "Service is unavailable", status: 503, code: "service_unavailable" },
        };
      }
    },
  );

  if (result.status === 202 && result.headers.get("Idempotency-Replayed") !== "true") {
    const body = await result.clone().json().catch(() => null) as { messageId?: string } | null;
    const messageId = body?.messageId;
    if (messageId) {
      // Dispatch depois da resposta: o 202 não espera a Meta (timeout de até 15 s).
      // `after` é best-effort; se não rodar, a mensagem fica QUEUED (ou DISPATCHING
      // vencida) e o sweep do cron despacha.
      after(() =>
        dispatchQueuedMessage(messageId).catch((error) => {
          logger.error(
            { errorName: error instanceof Error ? error.name : "UnknownError", messageId },
            "message dispatch failed",
          );
        }),
      );
    }
  }

  return result;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ tenantId: string }> },
) {
  const bodyResult = await readRequestBody(request);
  if ("response" in bodyResult) return bodyResult.response;

  const auth = await authorizeOrganization(request, bodyResult.body);
  if (auth instanceof Response) return auth;

  const { tenantId } = await context.params;
  if (!z.string().uuid().safeParse(tenantId).success) {
    return problem(404, "not_found", "Tenant was not found");
  }

  const rateLimit = await enforceOrganizationRateLimit(auth.organizationId, tenantId);
  if (rateLimit) return rateLimit;

  const url = new URL(request.url);
  const limitRaw = url.searchParams.get("limit");
  const limit = Math.min(Math.max(Number(limitRaw ?? 20) || 20, 1), 100);
  const status = url.searchParams.get("status");

  try {
    const tenant = await getPrisma().tenant.findFirst({
      where: { id: tenantId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!tenant) return problem(404, "not_found", "Tenant was not found");

    const messages = await getPrisma().message.findMany({
      where: {
        tenantId: tenant.id,
        ...(status ? { status: status.toUpperCase() as never } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        tenantId: true,
        connectionId: true,
        to: true,
        type: true,
        templateName: true,
        status: true,
        wamid: true,
        providerErrorCode: true,
        providerErrorTitle: true,
        providerErrorMessage: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return Response.json({
      data: messages.map((m) => ({
        id: m.id,
        tenantId: m.tenantId,
        connectionId: m.connectionId,
        to: m.to,
        type: m.type.toLowerCase(),
        templateName: m.templateName,
        status: m.status.toLowerCase(),
        wamid: m.wamid,
        providerErrorCode: m.providerErrorCode,
        providerErrorTitle: m.providerErrorTitle,
        providerErrorMessage: m.providerErrorMessage,
        createdAt: m.createdAt.toISOString(),
        updatedAt: m.updatedAt.toISOString(),
      })),
      nextCursor: null,
    });
  } catch (error) {
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "message list failed",
    );
    return problem(503, "service_unavailable", "Service is unavailable");
  }
}
