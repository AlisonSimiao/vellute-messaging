import {
  isFreshTimestamp,
  isValidHmacSignature,
  readHmacHeaders,
  requestParts,
} from "@/core/shared/security/hmac";
import { openSecret } from "@/core/shared/security/secret-box";
import { problem } from "@/core/shared/http/problem";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { logger } from "@/core/infrastructure/logging/logger";

export type OrganizationContext = { organizationId: string };

function getHmacParts(
  request: Request,
  body: Uint8Array,
  prefix: "X-Messaging" | "X-Platform",
) {
  const headers = readHmacHeaders(request, prefix);
  if (!headers || !isFreshTimestamp(headers.timestamp)) {
    return null;
  }

  return {
    headers,
    parts: requestParts(
      request,
      headers.timestamp,
      headers.nonce,
      body,
    ),
  };
}

export function authorizePlatform(
  request: Request,
  body: Uint8Array,
): Response | null {
  const keyId = process.env.PLATFORM_KEY_ID;
  const secret = process.env.PLATFORM_SECRET;
  if (!keyId || !secret) {
    logger.error("platform authentication is not configured");
    return problem(503, "service_unavailable", "Service is not configured");
  }

  const parsed = getHmacParts(request, body, "X-Platform");
  if (
    !parsed ||
    parsed.headers.keyId !== keyId ||
    !isValidHmacSignature(
      secret,
      parsed.parts,
      parsed.headers.signature,
    )
  ) {
    return problem(401, "unauthorized", "Authentication failed");
  }

  return null;
}

export async function authorizeOrganization(
  request: Request,
  body: Uint8Array,
): Promise<OrganizationContext | Response> {
  const parsed = getHmacParts(request, body, "X-Messaging");
  if (!parsed) {
    return problem(401, "unauthorized", "Authentication failed");
  }

  let credential;
  try {
    credential = await getPrisma().apiCredential.findUnique({
      where: { keyId: parsed.headers.keyId },
      include: { organization: true },
    });
  } catch (error) {
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "credential lookup failed",
    );
    return problem(503, "service_unavailable", "Service is unavailable");
  }

  if (
    !credential ||
    credential.status !== "ACTIVE" ||
    (credential.expiresAt !== null && credential.expiresAt <= new Date()) ||
    credential.organization.status !== "ACTIVE"
  ) {
    return problem(401, "unauthorized", "Authentication failed");
  }

  let secret: string;
  try {
    secret = openSecret(
      credential.secretCiphertext,
      credential.secretKeyId,
    );
  } catch (error) {
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "credential decryption failed",
    );
    return problem(503, "service_unavailable", "Service is unavailable");
  }

  if (
    !isValidHmacSignature(
      secret,
      parsed.parts,
      parsed.headers.signature,
    )
  ) {
    return problem(401, "unauthorized", "Authentication failed");
  }

  return { organizationId: credential.organizationId };
}
