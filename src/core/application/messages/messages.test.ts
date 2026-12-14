import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindFirst: vi.fn(),
  connectionFindMany: vi.fn(),
  suppressionFindUnique: vi.fn(),
  contactFindUnique: vi.fn(),
  messageCreate: vi.fn(),
}));

vi.mock("@/core/infrastructure/db/prisma", () => ({
  getPrisma: () => ({
    tenant: { findFirst: mocks.tenantFindFirst },
    whatsAppConnection: { findMany: mocks.connectionFindMany },
    channelSuppression: { findUnique: mocks.suppressionFindUnique },
    contact: { findUnique: mocks.contactFindUnique },
    message: { create: mocks.messageCreate },
  }),
}));

vi.mock("@/core/infrastructure/logging/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn() },
}));

vi.mock("@/core/infrastructure/meta/cloud-api", () => ({
  sendTemplateMessage: vi.fn(),
}));

import { createQueuedTemplateMessage, SendTemplateError } from "./messages";

const command = {
  tenantId: "22222222-2222-4222-8222-222222222222",
  organizationId: "11111111-1111-4111-8111-111111111111",
  to: "+5511999999999",
  templateName: "agendamento_criado",
  templateLanguage: "pt_BR",
  parameters: [{ type: "body" as const, value: "Ana" }],
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("createQueuedTemplateMessage", () => {
  it("resolves the connection by organization, not by tenant", async () => {
    mocks.tenantFindFirst.mockResolvedValue({
      id: command.tenantId,
      organizationId: command.organizationId,
      status: "ACTIVE",
    });
    mocks.connectionFindMany.mockResolvedValue([
      { id: "connection-1", status: "CONNECTED" },
    ]);
    mocks.suppressionFindUnique.mockResolvedValue(null);
    mocks.contactFindUnique.mockResolvedValue(null);
    mocks.messageCreate.mockResolvedValue({
      id: "message-1",
      status: "QUEUED",
      createdAt: new Date(),
    });

    await createQueuedTemplateMessage(command);

    expect(mocks.connectionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: command.organizationId },
      }),
    );
    expect(mocks.suppressionFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_phoneE164: {
            organizationId: command.organizationId,
            phoneE164: command.to,
          },
        },
      }),
    );
    expect(mocks.messageCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: command.tenantId,
          connectionId: "connection-1",
        }),
      }),
    );
  });

  it("blocks a suppressed recipient before creating the message", async () => {
    mocks.tenantFindFirst.mockResolvedValue({
      id: command.tenantId,
      organizationId: command.organizationId,
      status: "ACTIVE",
    });
    mocks.connectionFindMany.mockResolvedValue([
      { id: "connection-1", status: "CONNECTED" },
    ]);
    mocks.suppressionFindUnique.mockResolvedValue({ id: "suppression-1" });

    await expect(createQueuedTemplateMessage(command)).rejects.toMatchObject({
      code: "recipient_opted_out",
    });
    expect(mocks.messageCreate).not.toHaveBeenCalled();
  });

  it("requires connectionId when the organization has two connected numbers", async () => {
    mocks.tenantFindFirst.mockResolvedValue({
      id: command.tenantId,
      organizationId: command.organizationId,
      status: "ACTIVE",
    });
    mocks.connectionFindMany.mockResolvedValue([
      { id: "connection-1", status: "CONNECTED" },
      { id: "connection-2", status: "CONNECTED" },
    ]);

    const error = await createQueuedTemplateMessage(command).catch((e) => e);

    expect(error).toBeInstanceOf(SendTemplateError);
    expect((error as SendTemplateError).code).toBe("connection_ambiguous");
    expect(mocks.messageCreate).not.toHaveBeenCalled();
  });
});
