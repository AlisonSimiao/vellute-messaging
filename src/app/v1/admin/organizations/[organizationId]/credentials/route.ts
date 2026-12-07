import { randomBytes } from "node:crypto";
import { z } from "zod";
import { authorizePlatform } from "@/core/application/security/auth";
import { enforcePlatformRateLimit } from "@/core/application/rate-limit/rate-limit";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { logger } from "@/core/infrastructure/logging/logger";
import { executeIdempotently } from "@/core/application/idempotency/execute-idempotently";
import { problem } from "@/core/shared/http/problem";
import {
  parseJson,
  parseUuid,
  readRequestBody,
  requireIdempotencyKey,
  serializeStatus,
} from "@/core/shared/http/request";
import { sealSecret } from "@/core/shared/security/secret-box";

const createCredentialSchema = z
  .object({
    label: z.string().max(100).optional(),
    expiresAt: z.string().datetime().optional(),
  })
  .strict();

function serializeCredential<T extends {
  status: string;
}>(credential: T) {
  return { ...credential, status: serializeStatus(credential.status) };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ organizationId: string }> },
) {
  const bodyResult = await readRequestBody(request);
  if ("response" in bodyResult) return bodyResult.response;

  const authResponse = authorizePlatform(request, bodyResult.body);
  if (authResponse) return authResponse;

  const rateLimit = await enforcePlatformRateLimit();
  if (rateLimit) return rateLimit;

  const { organizationId: rawId } = await context.params;
  const organizationId = parseUuid(rawId);
  if (!organizationId) {
    return problem(404, "not_found", "Organization was not found");
  }

  try {
    const organization = await getPrisma().organization.findUnique({
      where: { id: organizationId },
      select: { id: true },
    });
    if (!organization) {
      return problem(404, "not_found", "Organization was not found");
    }

    const credentials = await getPrisma().apiCredential.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
      select: {
        keyId: true,
        label: true,
        status: true,
        expiresAt: true,
        lastUsedAt: true,
        createdAt: true,
      },
    });

    return Response.json({
      data: credentials.map(serializeCredential),
    });
  } catch (error) {
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "credential list failed",
    );
    return problem(503, "service_unavailable", "Service is unavailable");
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ organizationId: string }> },
) {
  const bodyResult = await readRequestBody(request);
  if ("response" in bodyResult) return bodyResult.response;

  const authResponse = authorizePlatform(request, bodyResult.body);
  if (authResponse) return authResponse;

  const rateLimit = await enforcePlatformRateLimit();
  if (rateLimit) return rateLimit;

  const { organizationId: rawId } = await context.params;
  const organizationId = parseUuid(rawId);
  if (!organizationId) {
    return problem(404, "not_found", "Organization was not found");
  }

  const idempotencyKey = requireIdempotencyKey(request);
  if (idempotencyKey instanceof Response) return idempotencyKey;

  const parsed = parseJson(bodyResult.body, createCredentialSchema);
  if ("response" in parsed) return parsed.response;

  return executeIdempotently(
    `platform:credentials:${organizationId}`,
    idempotencyKey,
    bodyResult.body,
    async (transaction) => {
      const organization = await transaction.organization.findUnique({
        where: { id: organizationId },
        select: { id: true, status: true },
      });
      if (!organization) {
        return {
          status: 404,
          body: {
            type: "about:blank",
            title: "Organization was not found",
            status: 404,
            code: "not_found",
          },
        };
      }
      if (organization.status !== "ACTIVE") {
        return {
          status: 409,
          body: {
            type: "about:blank",
            title: "Organization is not active",
            status: 409,
            code: "organization_inactive",
          },
        };
      }

      const activeCount = await transaction.apiCredential.count({
        where: { organizationId, status: "ACTIVE" },
      });
      if (activeCount >= 2) {
        return {
          status: 409,
          body: {
            type: "about:blank",
            title: "At most two active credentials are allowed",
            status: 409,
            code: "credential_limit_reached",
          },
        };
      }

      const secret = randomBytes(32).toString("base64url");
      const sealed = sealSecret(secret);
      const credential = await transaction.apiCredential.create({
        data: {
          organizationId,
          keyId: `msg_${randomBytes(18).toString("base64url")}`,
          secretCiphertext: new Uint8Array(sealed.ciphertext),
          secretKeyId: sealed.keyId,
          label: parsed.data.label,
          expiresAt: parsed.data.expiresAt
            ? new Date(parsed.data.expiresAt)
            : null,
        },
      });

      return {
        status: 201,
        body: {
          credential: serializeCredential({
            keyId: credential.keyId,
            label: credential.label,
            status: credential.status,
            expiresAt: credential.expiresAt,
            lastUsedAt: credential.lastUsedAt,
            createdAt: credential.createdAt,
          }),
          secret,
        },
      };
    },
  );
}
