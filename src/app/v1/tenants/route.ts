import { z } from "zod";
import { authorizeOrganization } from "@/core/application/security/auth";
import { enforceOrganizationRateLimit } from "@/core/application/rate-limit/rate-limit";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { logger } from "@/core/infrastructure/logging/logger";
import { executeIdempotently } from "@/core/application/idempotency/execute-idempotently";
import { problem } from "@/core/shared/http/problem";
import {
  parseJson,
  readRequestBody,
  requireIdempotencyKey,
} from "@/core/shared/http/request";

const createTenantSchema = z
  .object({
    externalId: z.string().trim().min(1).max(200),
    name: z.string().trim().min(1).max(200),
    metadata: z.record(z.string(), z.json()).optional(),
  })
  .strict();

function serializeTenant<T extends { status: string }>(tenant: T) {
  return { ...tenant, status: tenant.status.toLowerCase() };
}

export async function GET(request: Request) {
  const bodyResult = await readRequestBody(request);
  if ("response" in bodyResult) return bodyResult.response;

  const auth = await authorizeOrganization(request, bodyResult.body);
  if (auth instanceof Response) return auth;

  const rateLimit = await enforceOrganizationRateLimit(auth.organizationId);
  if (rateLimit) return rateLimit;

  const url = new URL(request.url);
  const limitValue = url.searchParams.get("limit");
  const limit = limitValue === null ? 25 : Number(limitValue);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return problem(400, "invalid_limit", "limit must be between 1 and 100");
  }

  const cursor = url.searchParams.get("cursor");
  let cursorId: string | undefined;
  if (cursor) {
    try {
      cursorId = Buffer.from(cursor, "base64url").toString("utf8");
    } catch {
      return problem(400, "invalid_cursor", "cursor is invalid");
    }
    if (!z.string().uuid().safeParse(cursorId).success) {
      return problem(400, "invalid_cursor", "cursor is invalid");
    }
  }

  const externalId = url.searchParams.get("externalId");
  if (externalId !== null && externalId.length > 200) {
    return problem(400, "invalid_external_id", "externalId is too long");
  }

  try {
    const tenants = await getPrisma().tenant.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(externalId ? { externalId } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
      take: limit + 1,
    });

    const hasMore = tenants.length > limit;
    const data = tenants.slice(0, limit).map(serializeTenant);

    return Response.json({
      data,
      nextCursor:
        hasMore && data.length > 0
          ? Buffer.from(data[data.length - 1].id).toString("base64url")
          : null,
    });
  } catch (error) {
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "tenant list failed",
    );
    return problem(503, "service_unavailable", "Service is unavailable");
  }
}

export async function POST(request: Request) {
  const bodyResult = await readRequestBody(request);
  if ("response" in bodyResult) return bodyResult.response;

  const auth = await authorizeOrganization(request, bodyResult.body);
  if (auth instanceof Response) return auth;

  const rateLimit = await enforceOrganizationRateLimit(auth.organizationId);
  if (rateLimit) return rateLimit;

  const idempotencyKey = requireIdempotencyKey(request);
  if (idempotencyKey instanceof Response) return idempotencyKey;

  const parsed = parseJson(bodyResult.body, createTenantSchema);
  if ("response" in parsed) return parsed.response;

  return executeIdempotently(
    `organization:${auth.organizationId}:tenants`,
    idempotencyKey,
    bodyResult.body,
    async (transaction) => {
      const unique = {
        organizationId_externalId: {
          organizationId: auth.organizationId,
          externalId: parsed.data.externalId,
        },
      };
      const existing = await transaction.tenant.findUnique({ where: unique });

      if (existing) {
        const updated = await transaction.tenant.update({
          where: { id: existing.id },
          data: {
            name: parsed.data.name,
            ...(parsed.data.metadata === undefined
              ? {}
              : { metadata: parsed.data.metadata }),
          },
        });
        return { status: 200, body: serializeTenant(updated) };
      }

      const created = await transaction.tenant.createMany({
        data: [
          {
            organizationId: auth.organizationId,
            externalId: parsed.data.externalId,
            name: parsed.data.name,
            metadata: parsed.data.metadata,
          },
        ],
        skipDuplicates: true,
      });
      const tenant = await transaction.tenant.findUnique({ where: unique });
      if (!tenant) {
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
        body: serializeTenant(tenant),
      };
    },
  );
}
