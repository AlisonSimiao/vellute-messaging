import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { logger } from "@/core/infrastructure/logging/logger";
import { problem } from "@/core/shared/http/problem";
import { openSecret, sealSecret } from "@/core/shared/security/secret-box";

export interface IdempotentResult {
  status: number;
  body: unknown;
}

type IdempotentAction = (
  transaction: Prisma.TransactionClient,
) => Promise<IdempotentResult>;

const RETENTION_HOURS = 24;

function replay(
  status: number,
  ciphertext: Uint8Array,
  keyId: string,
): Response {
  const body = JSON.parse(openSecret(ciphertext, keyId)) as unknown;
  return Response.json(body, {
    status,
    headers: { "Idempotency-Replayed": "true" },
  });
}

function isIdempotencyConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export async function executeIdempotently(
  scope: string,
  key: string,
  rawBody: Uint8Array,
  action: IdempotentAction,
): Promise<Response> {
  const requestHash = createHash("sha256").update(rawBody).digest("hex");
  const prisma = getPrisma();

  try {
    return await prisma.$transaction(
      async (transaction) => {
        const where = { scope_key: { scope, key } };
        const existing = await transaction.idempotencyRecord.findUnique({
          where,
        });

        if (existing && existing.expiresAt > new Date()) {
          if (existing.requestHash !== requestHash) {
            return problem(
              409,
              "idempotency_conflict",
              "Idempotency-Key was already used with a different request",
            );
          }
          return replay(
            existing.responseStatus,
            existing.responseCiphertext,
            existing.responseKeyId,
          );
        }

        if (existing) {
          await transaction.idempotencyRecord.delete({ where });
        }

        const result = await action(transaction);
        if (result.status >= 400) {
          return Response.json(result.body, { status: result.status });
        }

        const response = sealSecret(JSON.stringify(result.body));
        await transaction.idempotencyRecord.create({
          data: {
            scope,
            key,
            requestHash,
            responseCiphertext: new Uint8Array(response.ciphertext),
            responseKeyId: response.keyId,
            responseStatus: result.status,
            expiresAt: new Date(Date.now() + RETENTION_HOURS * 60 * 60 * 1000),
          },
        });

        return Response.json(result.body, { status: result.status });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (isIdempotencyConflict(error)) {
      try {
        const existing = await prisma.idempotencyRecord.findUnique({
          where: { scope_key: { scope, key } },
        });
        if (existing && existing.expiresAt > new Date()) {
          if (existing.requestHash !== requestHash) {
            return problem(
              409,
              "idempotency_conflict",
              "Idempotency-Key was already used with a different request",
            );
          }
          return replay(
            existing.responseStatus,
            existing.responseCiphertext,
            existing.responseKeyId,
          );
        }
      } catch (replayError) {
        logger.error(
          {
            errorName:
              replayError instanceof Error ? replayError.name : "UnknownError",
          },
          "idempotent response could not be loaded",
        );
        return problem(503, "service_unavailable", "Service is unavailable");
      }
    }

    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "idempotent operation failed",
    );
    return problem(503, "service_unavailable", "Service is unavailable");
  }
}
