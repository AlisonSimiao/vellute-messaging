import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createMany: vi.fn(),
  findMany: vi.fn(),
  update: vi.fn(),
  findConnection: vi.fn(),
  findTenants: vi.fn(),
  suppressionUpsert: vi.fn(),
  suppressionDeleteMany: vi.fn(),
  contactUpdateMany: vi.fn(),
  findMessage: vi.fn(),
  updateMessage: vi.fn(),
}));

vi.mock("@/core/infrastructure/db/prisma", () => ({
  getPrisma: () => ({
    webhookEvent: {
      createMany: mocks.createMany,
      findMany: mocks.findMany,
      update: mocks.update,
    },
    whatsAppConnection: { findFirst: mocks.findConnection },
    tenant: { findMany: mocks.findTenants },
    channelSuppression: {
      upsert: mocks.suppressionUpsert,
      deleteMany: mocks.suppressionDeleteMany,
    },
    contact: { updateMany: mocks.contactUpdateMany },
    message: { findFirst: mocks.findMessage, update: mocks.updateMessage },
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

const statusBody = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [
    {
      id: "waba-1",
      changes: [
        {
          field: "messages",
          value: {
            metadata: { phone_number_id: "phone-1" },
            statuses: [
              {
                id: "wamid.out.1",
                status: "delivered",
                timestamp: "1796600100",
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
  options: {
    signature?: string | null;
    secret?: string;
    headers?: Record<string, string>;
  } = {},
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
  mocks.findMany.mockImplementation(
    (args: { where: { dedupeKey: { in: string[] } } }) =>
      Promise.resolve(
        args.where.dedupeKey.in.map((dedupeKey, index) => ({
          id: `event-${index}`,
          dedupeKey,
        })),
      ),
  );
  mocks.update.mockResolvedValue({});
  mocks.findConnection.mockResolvedValue({ organizationId: "org-1" });
  mocks.findTenants.mockResolvedValue([{ id: "tenant-1" }, { id: "tenant-2" }]);
  mocks.suppressionUpsert.mockResolvedValue({});
  mocks.suppressionDeleteMany.mockResolvedValue({ count: 0 });
  mocks.contactUpdateMany.mockResolvedValue({ count: 1 });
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
  it("persists a sanitized event and applies opt-out to the contact", async () => {
    const response = await POST(signedRequest(messageBody));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      received: 1,
      inserted: 1,
      processed: 1,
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

    expect(mocks.findConnection).toHaveBeenCalledWith({
      where: { phoneNumberId: "phone-1" },
      select: { organizationId: true },
    });
    expect(mocks.findTenants).toHaveBeenCalledWith({
      where: { organizationId: "org-1" },
      select: { id: true },
    });
    expect(mocks.suppressionUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_phoneE164: {
            organizationId: "org-1",
            phoneE164: "+5511999999999",
          },
        },
        create: expect.objectContaining({
          organizationId: "org-1",
          phoneE164: "+5511999999999",
          source: "WHATSAPP_REPLY",
        }),
      }),
    );
    // O STOP vale para o número inteiro: todos os tenants da organização.
    expect(mocks.contactUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: { in: ["tenant-1", "tenant-2"] },
          phoneE164: "+5511999999999",
        },
        data: expect.objectContaining({
          optInStatus: "OPTED_OUT",
          optInSource: "WHATSAPP_REPLY",
        }),
      }),
    );
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "event-0" },
        data: expect.objectContaining({ status: "PROCESSED" }),
      }),
    );
  });

  it("returns 200 when the database reports a duplicate", async () => {
    mocks.createMany.mockResolvedValue({ count: 0 });
    mocks.findMany.mockResolvedValue([]);

    const response = await POST(signedRequest(messageBody));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      received: 1,
      inserted: 0,
      processed: 0,
    });
    expect(mocks.contactUpdateMany).not.toHaveBeenCalled();
  });

  it("ignores an inbound message when no connection matches", async () => {
    mocks.findConnection.mockResolvedValue(null);

    const response = await POST(signedRequest(messageBody));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ processed: 0 });

    expect(mocks.contactUpdateMany).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "IGNORED",
          lastError: "connection_not_found",
        }),
      }),
    );
  });

  it("ignores a status event whose message is unknown", async () => {
    mocks.findMessage.mockResolvedValue(null);

    const response = await POST(signedRequest(statusBody));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ processed: 0 });
    expect(mocks.updateMessage).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "IGNORED",
          lastError: "message_not_found",
        }),
      }),
    );
  });

  it("never regresses a delivered message back to sent", async () => {
    mocks.findMessage.mockResolvedValue({ id: "message-1", status: "DELIVERED" });

    const response = await POST(signedRequest(statusBody));

    expect(response.status).toBe(200);
    expect(mocks.updateMessage).not.toHaveBeenCalled();
  });

  it("applies a newer status monotonically", async () => {
    mocks.findMessage.mockResolvedValue({ id: "message-1", status: "SENT" });

    const response = await POST(signedRequest(statusBody));

    expect(response.status).toBe(200);
    expect(mocks.updateMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "message-1" },
        data: expect.objectContaining({ status: "DELIVERED" }),
      }),
    );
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

  it("marks the event as failed when processing throws but still acks", async () => {
    mocks.contactUpdateMany.mockRejectedValueOnce(new Error("write failed"));

    const response = await POST(signedRequest(messageBody));

    expect(response.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "FAILED" }),
      }),
    );
  });
});
