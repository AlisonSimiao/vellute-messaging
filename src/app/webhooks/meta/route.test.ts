import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createMany: vi.fn(),
}));

vi.mock("@/core/infrastructure/db/prisma", () => ({
  getPrisma: () => ({
    webhookEvent: { createMany: mocks.createMany },
  }),
}));

vi.mock("@/core/infrastructure/logging/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn() },
}));

import { GET, POST } from "./route";

const appSecret = "meta_app_secret_test";
const verifyToken = "verify_token_test";

const messageBody = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [
    {
      id: "waba-1",
      time: 1796600000,
      changes: [
        {
          field: "messages",
          value: {
            metadata: { phone_number_id: "phone-1" },
            contacts: [{ profile: { name: "Ana" }, wa_id: "5511999999999" }],
            messages: [
              {
                from: "5511999999999",
                id: "wamid.1",
                timestamp: "1796600000",
                type: "text",
                text: { body: "CANCELAR" },
              },
            ],
          },
        },
      ],
    },
  ],
});

function signedRequest(
  body: string,
  options: { signature?: string | null; secret?: string; headers?: Record<string, string> } = {},
): Request {
  const signature = createHmac("sha256", options.secret ?? appSecret)
    .update(body)
    .digest("hex");
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...options.headers,
  };

  if (options.signature !== null) {
    headers["x-hub-signature-256"] = options.signature ?? `sha256=${signature}`;
  }

  return new Request("https://messaging.test/webhooks/meta", {
    method: "POST",
    headers,
    body,
  });
}

beforeEach(() => {
  process.env.META_APP_SECRET = appSecret;
  process.env.META_VERIFY_TOKEN = verifyToken;
  mocks.createMany.mockResolvedValue({ count: 1 });
});

afterEach(() => {
  delete process.env.META_APP_SECRET;
  delete process.env.META_VERIFY_TOKEN;
  vi.clearAllMocks();
});

describe("GET /webhooks/meta", () => {
  it("returns the challenge when mode and token are valid", async () => {
    const response = await GET(
      new Request(
        `https://messaging.test/webhooks/meta?hub.mode=subscribe&hub.verify_token=${verifyToken}&hub.challenge=challenge-123`,
      ),
    );

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("challenge-123");
    expect(response.headers.get("content-type")).toContain("text/plain");
  });

  it("rejects a wrong token or mode", async () => {
    const wrongToken = await GET(
      new Request(
        "https://messaging.test/webhooks/meta?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=abc",
      ),
    );
    const wrongMode = await GET(
      new Request(
        `https://messaging.test/webhooks/meta?hub.mode=unsubscribe&hub.verify_token=${verifyToken}&hub.challenge=abc`,
      ),
    );

    expect(wrongToken.status).toBe(403);
    expect(wrongMode.status).toBe(403);
  });

  it("returns 503 when the verify token is not configured", async () => {
    delete process.env.META_VERIFY_TOKEN;

    const response = await GET(
      new Request(
        `https://messaging.test/webhooks/meta?hub.mode=subscribe&hub.verify_token=${verifyToken}&hub.challenge=abc`,
      ),
    );

    expect(response.status).toBe(503);
  });
});

describe("POST /webhooks/meta", () => {
  it("persists a sanitized inbound event", async () => {
    const response = await POST(signedRequest(messageBody));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      received: 1,
      inserted: 1,
    });

    const data = mocks.createMany.mock.calls[0][0].data as Array<{
      dedupeKey: string;
      payload: Record<string, unknown>;
      status: string;
    }>;
    const serialized = JSON.stringify(data);

    expect(data).toHaveLength(1);
    expect(data[0].status).toBe("RECEIVED");
    expect(data[0].payload).toMatchObject({
      kind: "message",
      message: { id: "wamid.1", classification: "OPT_OUT" },
    });
    expect(serialized).not.toContain("5511999999999");
    expect(serialized).not.toContain("Ana");
    expect(serialized).not.toContain("CANCELAR");
  });

  it("returns 200 when the database reports a duplicate", async () => {
    mocks.createMany.mockResolvedValue({ count: 0 });

    const response = await POST(signedRequest(messageBody));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      received: 1,
      inserted: 0,
    });
  });

  it("rejects a request with an invalid signature without persisting", async () => {
    const response = await POST(
      signedRequest(messageBody, { secret: "another-secret" }),
    );

    expect(response.status).toBe(401);
    expect(mocks.createMany).not.toHaveBeenCalled();
  });

  it("rejects a request without a signature", async () => {
    const response = await POST(signedRequest(messageBody, { signature: null }));

    expect(response.status).toBe(401);
    expect(mocks.createMany).not.toHaveBeenCalled();
  });

  it("returns 503 when the app secret is not configured", async () => {
    delete process.env.META_APP_SECRET;

    const response = await POST(signedRequest(messageBody));

    expect(response.status).toBe(503);
    expect(mocks.createMany).not.toHaveBeenCalled();
  });

  it("rejects invalid JSON even with a valid signature", async () => {
    const response = await POST(signedRequest("{not-json"));

    expect(response.status).toBe(400);
    expect(mocks.createMany).not.toHaveBeenCalled();
  });

  it("rejects a body above the Meta limit", async () => {
    const response = await POST(
      signedRequest("{}", {
        headers: { "content-length": String(3 * 1024 * 1024 + 1) },
      }),
    );

    expect(response.status).toBe(413);
    expect(mocks.createMany).not.toHaveBeenCalled();
  });

  it("returns 503 when persistence fails so Meta retries", async () => {
    mocks.createMany.mockRejectedValueOnce(new Error("database unavailable"));

    const response = await POST(signedRequest(messageBody));

    expect(response.status).toBe(503);
  });
});
