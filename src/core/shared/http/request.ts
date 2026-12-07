import { z } from "zod";
import { problem } from "./problem";

export const MAX_REQUEST_BODY_BYTES = 1_048_576;

export async function readRequestBody(
  request: Request,
  maxBytes: number = MAX_REQUEST_BODY_BYTES,
): Promise<{ body: Uint8Array } | { response: Response }> {
  const declaredLength = request.headers.get("content-length");
  if (
    declaredLength !== null &&
    Number.isFinite(Number(declaredLength)) &&
    Number(declaredLength) > maxBytes
  ) {
    return {
      response: problem(413, "request_too_large", "Request body is too large"),
    };
  }

  if (!request.body) return { body: new Uint8Array() };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return {
          response: problem(
            413,
            "request_too_large",
            "Request body is too large",
          ),
        };
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { body };
}

export function parseJson<T>(
  body: Uint8Array,
  schema: z.ZodType<T>,
): { data: T } | { response: Response } {
  let value: unknown;

  try {
    value = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return {
      response: problem(400, "invalid_json", "Request body must be valid JSON"),
    };
  }

  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    return {
      response: problem(400, "validation_error", "Request body is invalid"),
    };
  }

  return { data: parsed.data };
}

export function requireIdempotencyKey(request: Request): string | Response {
  const key = request.headers.get("Idempotency-Key");

  if (!key || key.length < 8 || key.length > 128) {
    return problem(
      400,
      "invalid_idempotency_key",
      "Idempotency-Key must be between 8 and 128 characters",
    );
  }

  return key;
}

export function parseUuid(value: string): string | null {
  const parsed = z.string().uuid().safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function serializeStatus(status: string): string {
  return status.toLowerCase();
}
