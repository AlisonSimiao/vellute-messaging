import { authorizePlatform } from "@/core/application/security/auth";
import { enforcePlatformRateLimit } from "@/core/application/rate-limit/rate-limit";
import { executeIdempotently } from "@/core/application/idempotency/execute-idempotently";
import { problem } from "@/core/shared/http/problem";
import {
  requireIdempotencyKey,
  parseUuid,
  readRequestBody,
  serializeStatus,
} from "@/core/shared/http/request";

export async function POST(
  request: Request,
  context: {
    params: Promise<{ organizationId: string; keyId: string }>;
  },
) {
  const bodyResult = await readRequestBody(request);
  if ("response" in bodyResult) return bodyResult.response;

  const authResponse = authorizePlatform(request, bodyResult.body);
  if (authResponse) return authResponse;

  const rateLimit = await enforcePlatformRateLimit();
  if (rateLimit) return rateLimit;

  const { organizationId: rawOrganizationId, keyId } = await context.params;
  const organizationId = parseUuid(rawOrganizationId);
  if (!organizationId) {
    return problem(404, "not_found", "Credential was not found");
  }

  const idempotencyKey = requireIdempotencyKey(request);
  if (idempotencyKey instanceof Response) return idempotencyKey;

  return executeIdempotently(
    `platform:credentials:revoke:${organizationId}:${keyId}`,
    idempotencyKey,
    bodyResult.body,
    async (transaction) => {
      const credential = await transaction.apiCredential.findFirst({
        where: { organizationId, keyId },
      });
      if (!credential) {
        return {
          status: 404,
          body: {
            type: "about:blank",
            title: "Credential was not found",
            status: 404,
            code: "not_found",
          },
        };
      }

      const revoked =
        credential.status === "REVOKED"
          ? credential
          : await transaction.apiCredential.update({
              where: { keyId },
              data: { status: "REVOKED" },
            });

      return {
        status: 200,
        body: {
          keyId: revoked.keyId,
          label: revoked.label,
          status: serializeStatus(revoked.status),
          expiresAt: revoked.expiresAt,
          lastUsedAt: revoked.lastUsedAt,
          createdAt: revoked.createdAt,
        },
      };
    },
  );
}
