import { z } from "zod";
import { enforceOrganizationRateLimit } from "@/core/application/rate-limit/rate-limit";
import { authorizeOrganization } from "@/core/application/security/auth";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { logger } from "@/core/infrastructure/logging/logger";
import { problem } from "@/core/shared/http/problem";
import { readRequestBody } from "@/core/shared/http/request";

export async function GET(
  request: Request,
  context: { params: Promise<{ tenantId: string; messageId: string }> },
) {
  const bodyResult = await readRequestBody(request);
  if ("response" in bodyResult) return bodyResult.response;

  const auth = await authorizeOrganization(request, bodyResult.body);
  if (auth instanceof Response) return auth;

  const { tenantId, messageId } = await context.params;
  if (!z.string().uuid().safeParse(tenantId).success || !z.string().uuid().safeParse(messageId).success) {
    return problem(404, "not_found", "Message was not found");
  }

  const rateLimit = await enforceOrganizationRateLimit(auth.organizationId, tenantId);
  if (rateLimit) return rateLimit;

  try {
    const tenant = await getPrisma().tenant.findFirst({
      where: { id: tenantId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!tenant) return problem(404, "not_found", "Tenant was not found");

    const message = await getPrisma().message.findFirst({
      where: { id: messageId, tenantId: tenant.id },
      include: {
        attempts: {
          orderBy: { attemptNumber: "asc" },
          select: {
            attemptNumber: true,
            outcome: true,
            httpStatus: true,
            providerCode: true,
            providerTitle: true,
            providerMessage: true,
            requestId: true,
            startedAt: true,
            finishedAt: true,
            durationMs: true,
          },
        },
      },
    });
    if (!message) return problem(404, "not_found", "Message was not found");

    return Response.json({
      id: message.id,
      tenantId: message.tenantId,
      connectionId: message.connectionId,
      to: message.to,
      type: message.type.toLowerCase(),
      templateName: message.templateName,
      status: message.status.toLowerCase(),
      wamid: message.wamid,
      providerErrorCode: message.providerErrorCode,
      providerErrorTitle: message.providerErrorTitle,
      providerErrorMessage: message.providerErrorMessage,
      createdAt: message.createdAt.toISOString(),
      updatedAt: message.updatedAt.toISOString(),
      payload: message.payload,
      metadata: message.metadata,
      queuedAt: message.queuedAt.toISOString(),
      nextAttemptAt: message.nextAttemptAt?.toISOString() ?? null,
      sentAt: message.sentAt?.toISOString() ?? null,
      deliveredAt: message.deliveredAt?.toISOString() ?? null,
      readAt: message.readAt?.toISOString() ?? null,
      failedAt: message.failedAt?.toISOString() ?? null,
      pricing:
        message.pricingBillable === null &&
        message.pricingCategory === null &&
        message.pricingModel === null &&
        message.pricingType === null
          ? null
          : {
              billable: message.pricingBillable,
              category: message.pricingCategory,
              model: message.pricingModel,
              type: message.pricingType,
            },
      attempts: message.attempts.map((a) => ({
        attemptNumber: a.attemptNumber,
        outcome: a.outcome,
        httpStatus: a.httpStatus,
        providerCode: a.providerCode,
        providerTitle: a.providerTitle,
        providerMessage: a.providerMessage,
        requestId: a.requestId,
        startedAt: a.startedAt.toISOString(),
        finishedAt: a.finishedAt?.toISOString() ?? null,
        durationMs: a.durationMs,
      })),
      events: [],
    });
  } catch (error) {
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "message lookup failed",
    );
    return problem(503, "service_unavailable", "Service is unavailable");
  }
}
