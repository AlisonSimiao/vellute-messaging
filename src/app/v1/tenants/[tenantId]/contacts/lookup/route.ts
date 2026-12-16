import { z } from "zod";
import {
  ContactError,
  lookupContact,
  PHONE_E164_PATTERN,
} from "@/core/application/contacts/contacts";
import { enforceOrganizationRateLimit } from "@/core/application/rate-limit/rate-limit";
import { authorizeOrganization } from "@/core/application/security/auth";
import { logger } from "@/core/infrastructure/logging/logger";
import { problem } from "@/core/shared/http/problem";
import { parseJson, readRequestBody } from "@/core/shared/http/request";

// Consulta por POST para o telefone ir no corpo, nunca na URL.
const lookupSchema = z
  .object({ phoneE164: z.string().regex(PHONE_E164_PATTERN) })
  .strict();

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

  const parsed = parseJson(bodyResult.body, lookupSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const contact = await lookupContact({
      organizationId: auth.organizationId,
      tenantId,
      phoneE164: parsed.data.phoneE164,
    });
    return Response.json(contact);
  } catch (error) {
    if (error instanceof ContactError && error.code === "tenant_not_found") {
      return problem(404, "not_found", "Tenant was not found");
    }
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "contact lookup failed",
    );
    return problem(503, "service_unavailable", "Service is unavailable");
  }
}
