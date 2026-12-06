import {
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";

export interface HmacRequestParts {
  method: string;
  pathWithQuery: string;
  timestamp: string;
  nonce: string;
  idempotencyKey: string | null;
  body: Uint8Array;
}

export function createCanonicalRequest(parts: HmacRequestParts): string {
  const bodyHash = createHash("sha256").update(parts.body).digest("hex");
  return [
    parts.method.toUpperCase(),
    parts.pathWithQuery,
    parts.timestamp,
    parts.nonce,
    parts.idempotencyKey ?? "-",
    bodyHash,
  ].join("\n");
}

export function createHmacSignature(
  secret: string,
  parts: HmacRequestParts,
): string {
  return `v1=${createHmac("sha256", secret)
    .update(createCanonicalRequest(parts))
    .digest("hex")}`;
}

export function isValidHmacSignature(
  secret: string,
  parts: HmacRequestParts,
  signature: string,
): boolean {
  const expected = createHmacSignature(secret, parts);
  const expectedBytes = Buffer.from(expected.slice(3), "hex");
  const supplied = /^v1=([a-f0-9]{64})$/i.exec(signature);

  if (!supplied) {
    return false;
  }

  const suppliedBytes = Buffer.from(supplied[1], "hex");
  return (
    expectedBytes.byteLength === suppliedBytes.byteLength &&
    timingSafeEqual(expectedBytes, suppliedBytes)
  );
}

export interface HmacHeaders {
  keyId: string;
  timestamp: string;
  nonce: string;
  signature: string;
}

export function readHmacHeaders(
  request: Request,
  prefix: "X-Messaging" | "X-Platform",
): HmacHeaders | null {
  const keyId = request.headers.get(`${prefix}-Key-Id`);
  const timestamp = request.headers.get(`${prefix}-Timestamp`);
  const nonce = request.headers.get(`${prefix}-Nonce`);
  const signature = request.headers.get(`${prefix}-Signature`);

  if (
    !keyId ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(keyId) ||
    !timestamp ||
    !/^\d{10,13}$/.test(timestamp) ||
    !nonce ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      nonce,
    ) ||
    !signature
  ) {
    return null;
  }

  return { keyId, timestamp, nonce, signature };
}

export function isFreshTimestamp(
  timestamp: string,
  nowMilliseconds = Date.now(),
): boolean {
  const parsed = Number(timestamp);
  const timestampMilliseconds =
    timestamp.length === 10 ? parsed * 1000 : parsed;

  return (
    Number.isSafeInteger(timestampMilliseconds) &&
    Math.abs(nowMilliseconds - timestampMilliseconds) <= 300_000
  );
}

export function requestParts(
  request: Request,
  timestamp: string,
  nonce: string,
  body: Uint8Array,
): HmacRequestParts {
  const url = new URL(request.url);

  return {
    method: request.method,
    pathWithQuery: `${url.pathname}${url.search}`,
    timestamp,
    nonce,
    idempotencyKey: request.headers.get("Idempotency-Key"),
    body,
  };
}
