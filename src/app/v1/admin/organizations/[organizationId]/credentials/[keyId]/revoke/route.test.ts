import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  executeIdempotently: vi.fn(),
}));

vi.mock("@/core/application/security/auth", () => ({
  authorizePlatform: vi.fn().mockReturnValue(null),
}));

vi.mock("@/core/application/rate-limit/rate-limit", () => ({
  enforcePlatformRateLimit: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/core/application/idempotency/execute-idempotently", () => ({
  executeIdempotently: mocks.executeIdempotently,
}));

import { POST } from "./route";

const params = {
  params: Promise.resolve({
    organizationId: "11111111-1111-4111-8111-111111111111",
    keyId: "msg_credential",
  }),
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("credential revocation route", () => {
  it("requires an idempotency key before revoking a credential", async () => {
    const response = await POST(
      new Request(
        "https://messaging.test/v1/admin/organizations/11111111-1111-4111-8111-111111111111/credentials/msg_credential/revoke",
        { method: "POST" },
      ),
      params,
    );

    expect(response.status).toBe(400);
    expect(mocks.executeIdempotently).not.toHaveBeenCalled();
  });

  it("uses the credential scope and idempotency key for revocation", async () => {
    mocks.executeIdempotently.mockResolvedValue(Response.json({ status: "revoked" }));

    const response = await POST(
      new Request(
        "https://messaging.test/v1/admin/organizations/11111111-1111-4111-8111-111111111111/credentials/msg_credential/revoke",
        {
          method: "POST",
          headers: { "Idempotency-Key": "revoke-key-123" },
        },
      ),
      params,
    );

    expect(response.status).toBe(200);
    expect(mocks.executeIdempotently).toHaveBeenCalledWith(
      "platform:credentials:revoke:11111111-1111-4111-8111-111111111111:msg_credential",
      "revoke-key-123",
      new Uint8Array(),
      expect.any(Function),
    );
  });
});
