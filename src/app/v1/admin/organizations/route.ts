import { z } from "zod";
import { authorizePlatform } from "@/core/application/security/auth";
import { enforcePlatformRateLimit } from "@/core/application/rate-limit/rate-limit";
import { executeIdempotently } from "@/core/application/idempotency/execute-idempotently";
import {
  parseJson,
  readRequestBody,
  requireIdempotencyKey,
} from "@/core/shared/http/request";

const createOrganizationSchema = z
  .object({
    externalId: z.string().trim().min(1).max(200),
    name: z.string().trim().min(1).max(200),
    metaBillingMode: z.literal("DIRECT").optional(),
    metadata: z.record(z.string(), z.json()).optional(),
  })
  .strict();

function serializeOrganization<T extends {
  status: string;
}>(organization: T) {
  return { ...organization, status: organization.status.toLowerCase() };
}

export async function POST(request: Request) {
  const bodyResult = await readRequestBody(request);
  if ("response" in bodyResult) return bodyResult.response;

  const authResponse = authorizePlatform(request, bodyResult.body);
  if (authResponse) return authResponse;

  const rateLimit = await enforcePlatformRateLimit();
  if (rateLimit) return rateLimit;

  const idempotencyKey = requireIdempotencyKey(request);
  if (idempotencyKey instanceof Response) return idempotencyKey;

  const parsed = parseJson(bodyResult.body, createOrganizationSchema);
  if ("response" in parsed) return parsed.response;

  return executeIdempotently(
    "platform:organizations",
    idempotencyKey,
    bodyResult.body,
    async (transaction) => {
      const created = await transaction.organization.createMany({
        data: [
          {
            externalId: parsed.data.externalId,
            name: parsed.data.name,
            metaBillingMode: "DIRECT",
            metadata: parsed.data.metadata,
          },
        ],
        skipDuplicates: true,
      });
      const organization = await transaction.organization.findUnique({
        where: { externalId: parsed.data.externalId },
      });
      if (!organization) {
        return {
          status: 503,
          body: {
            type: "about:blank",
            title: "Service is unavailable",
            status: 503,
            code: "service_unavailable",
          },
        };
      }

      return {
        status: created.count === 1 ? 201 : 200,
        body: serializeOrganization(organization),
      };
    },
  );
}
