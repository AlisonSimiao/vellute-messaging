import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  executeIdempotently: vi.fn(),
  dispatchQueuedMessage: vi.fn(),
}));

vi.mock("next/server", () => ({ after: mocks.after }));

vi.mock("@/core/application/security/auth", () => ({
  authorizeOrganization: vi.fn().mockResolvedValue({
    organizationId: "11111111-1111-4111-8111-111111111111",
  }),
}));

vi.mock("@/core/application/rate-limit/rate-limit", () => ({
  enforceOrganizationRateLimit: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/core/application/idempotency/execute-idempotently", () => ({
  executeIdempotently: mocks.executeIdempotently,
}));

vi.mock("@/core/application/messages/messages", () => ({
  createQueuedTemplateMessage: vi.fn(),
  dispatchQueuedMessage: mocks.dispatchQueuedMessage,
  SendTemplateError: class extends Error {},
}));

vi.mock("@/core/infrastructure/db/prisma", () => ({ getPrisma: vi.fn() }));

vi.mock("@/core/infrastructure/logging/logger", () => ({
  logger: { error: vi.fn() },
}));

import { POST } from "./route";

const tenantId = "22222222-2222-4222-8222-222222222222";
const messageId = "33333333-3333-4333-8333-333333333333";

function sendRequest(): Request {
  return new Request(`https://messaging.test/v1/tenants/${tenantId}/messages`, {
    method: "POST",
    headers: { "Idempotency-Key": "lembrete:clinica:agendamento:1" },
    body: JSON.stringify({
      to: "+5511999999999",
      type: "template",
      template: { name: "lembrete_agendamento", language: "pt_BR", parameters: [] },
    }),
  });
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("POST /v1/tenants/{tenantId}/messages", () => {
  it("responde 202 sem esperar o dispatch e agenda o envio para depois da resposta", async () => {
    mocks.executeIdempotently.mockResolvedValue(
      Response.json({ messageId, status: "queued", createdAt: "2026-12-15T12:00:00.000Z" }, { status: 202 }),
    );
    mocks.dispatchQueuedMessage.mockResolvedValue(undefined);

    const response = await POST(sendRequest(), { params: Promise.resolve({ tenantId }) });

    expect(response.status).toBe(202);
    expect(mocks.dispatchQueuedMessage).not.toHaveBeenCalled();
    expect(mocks.after).toHaveBeenCalledTimes(1);

    await mocks.after.mock.calls[0][0]();
    expect(mocks.dispatchQueuedMessage).toHaveBeenCalledWith(messageId);
  });

  it("não agenda dispatch quando a resposta é replay da idempotência", async () => {
    mocks.executeIdempotently.mockResolvedValue(
      Response.json(
        { messageId, status: "queued", createdAt: "2026-12-15T12:00:00.000Z" },
        { status: 202, headers: { "Idempotency-Replayed": "true" } },
      ),
    );

    const response = await POST(sendRequest(), { params: Promise.resolve({ tenantId }) });

    expect(response.status).toBe(202);
    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("não agenda dispatch quando o envio é recusado", async () => {
    mocks.executeIdempotently.mockResolvedValue(
      Response.json({ code: "recipient_opted_out" }, { status: 422 }),
    );

    const response = await POST(sendRequest(), { params: Promise.resolve({ tenantId }) });

    expect(response.status).toBe(422);
    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("falha no dispatch agendado não propaga erro", async () => {
    mocks.executeIdempotently.mockResolvedValue(
      Response.json({ messageId, status: "queued", createdAt: "2026-12-15T12:00:00.000Z" }, { status: 202 }),
    );
    mocks.dispatchQueuedMessage.mockRejectedValue(new Error("boom"));

    await POST(sendRequest(), { params: Promise.resolve({ tenantId }) });

    await expect(mocks.after.mock.calls[0][0]()).resolves.toBeUndefined();
  });
});
