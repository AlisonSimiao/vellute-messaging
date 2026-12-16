import { z } from "zod";
import {
  ContactError,
  PHONE_E164_PATTERN,
  setContactConsent,
} from "@/core/application/contacts/contacts";
import { enforceOrganizationRateLimit } from "@/core/application/rate-limit/rate-limit";
import { authorizeOrganization } from "@/core/application/security/auth";
import { logger } from "@/core/infrastructure/logging/logger";
import { problem } from "@/core/shared/http/problem";
import { parseJson, readRequestBody } from "@/core/shared/http/request";

// Telefone no corpo, nunca na URL: URLs vão para logs de acesso e breadcrumbs.
const setConsentSchema = z
  .object({
    phoneE164: z.string().regex(PHONE_E164_PATTERN),
    status: z.enum(["opted_in", "opted_out"]),
    source: z.enum(["consumer_asserted", "manual"]).default("consumer_asserted"),
  })
  .strict();

export async function PUT(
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

  const parsed = parseJson(bodyResult.body, setConsentSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const contact = await setContactConsent({
      organizationId: auth.organizationId,
      tenantId,
      ...parsed.data,
    });
    return Response.json(contact);
  } catch (error) {
    if (error instanceof ContactError) {
      return error.code === "tenant_not_found"
        ? problem(404, "not_found", "Tenant was not found")
        : problem(409, "recipient_opted_out", "Recipient opted out on WhatsApp; only the recipient can opt back in");
    }
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "contact consent update failed",
    );
    return problem(503, "service_unavailable", "Service is unavailable");
  }
}
