import { authorizeOrganization } from "@/core/application/security/auth";
import { enforceOrganizationRateLimit } from "@/core/application/rate-limit/rate-limit";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { logger } from "@/core/infrastructure/logging/logger";
import { problem } from "@/core/shared/http/problem";
import { readRequestBody } from "@/core/shared/http/request";

export async function GET(request: Request) {
  const bodyResult = await readRequestBody(request);
  if ("response" in bodyResult) return bodyResult.response;

  const auth = await authorizeOrganization(request, bodyResult.body);
  if (auth instanceof Response) return auth;

  const rateLimit = await enforceOrganizationRateLimit(auth.organizationId);
  if (rateLimit) return rateLimit;

  try {
    const organization = await getPrisma().organization.findUnique({
      where: { id: auth.organizationId },
    });
    if (!organization) {
      return problem(404, "not_found", "Organization was not found");
    }

    return Response.json({
      ...organization,
      status: organization.status.toLowerCase(),
    });
  } catch (error) {
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "organization lookup failed",
    );
    return problem(503, "service_unavailable", "Service is unavailable");
  }
}
