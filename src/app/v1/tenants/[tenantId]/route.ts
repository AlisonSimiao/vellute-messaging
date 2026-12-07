import { z } from "zod";
import { authorizeOrganization } from "@/core/application/security/auth";
import { enforceOrganizationRateLimit } from "@/core/application/rate-limit/rate-limit";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { logger } from "@/core/infrastructure/logging/logger";
import { problem } from "@/core/shared/http/problem";
import { parseJson, readRequestBody } from "@/core/shared/http/request";

const updateTenantSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    metadata: z.record(z.string(), z.json()).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

function serializeTenant<T extends { status: string }>(tenant: T) {
  return { ...tenant, status: tenant.status.toLowerCase() };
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

  const rateLimit = await enforceOrganizationRateLimit(
    auth.organizationId,
    tenantId,
  );
  if (rateLimit) return rateLimit;

  try {
    const tenant = await getPrisma().tenant.findFirst({
      where: { id: tenantId, organizationId: auth.organizationId },
    });
    if (!tenant) return problem(404, "not_found", "Tenant was not found");

    return Response.json(serializeTenant(tenant));
  } catch (error) {
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "tenant lookup failed",
    );
    return problem(503, "service_unavailable", "Service is unavailable");
  }
}

export async function PATCH(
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

  const rateLimit = await enforceOrganizationRateLimit(
    auth.organizationId,
    tenantId,
  );
  if (rateLimit) return rateLimit;

  const parsed = parseJson(bodyResult.body, updateTenantSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const updated = await getPrisma().tenant.updateMany({
      where: { id: tenantId, organizationId: auth.organizationId },
      data: parsed.data,
    });
    if (updated.count !== 1) {
      return problem(404, "not_found", "Tenant was not found");
    }

    const tenant = await getPrisma().tenant.findFirst({
      where: { id: tenantId, organizationId: auth.organizationId },
    });
    if (!tenant) return problem(404, "not_found", "Tenant was not found");

    return Response.json(serializeTenant(tenant));
  } catch (error) {
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "tenant update failed",
    );
    return problem(503, "service_unavailable", "Service is unavailable");
  }
}
