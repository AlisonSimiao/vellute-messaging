import { describe, expect, it } from "vitest";
import {
  createHmacSignature,
  isFreshTimestamp,
  isValidHmacSignature,
  type HmacRequestParts,
} from "./hmac";

const parts: HmacRequestParts = {
  method: "POST",
  pathWithQuery: "/v1/tenants?limit=20",
  timestamp: "1796589216",
  nonce: "nonce-value",
  idempotencyKey: "test-key-123",
  body: Buffer.from('{"name":"Clinic"}'),
};

describe("request HMAC", () => {
  it("verifies the signature for the exact canonical request", () => {
    const signature = createHmacSignature("secret", parts);

    expect(isValidHmacSignature("secret", parts, signature)).toBe(true);
    expect(
      isValidHmacSignature("secret", { ...parts, body: Buffer.from("{}") }, signature),
    ).toBe(false);
  });

  it("accepts timestamps only inside the five-minute window", () => {
    expect(isFreshTimestamp("1796589216", 1_796_589_216_000)).toBe(true);
    expect(isFreshTimestamp("1796588915", 1_796_589_216_000)).toBe(false);
  });

  it("rejects malformed signatures", () => {
    expect(isValidHmacSignature("secret", parts, "v1=not-hex")).toBe(false);
  });
});
