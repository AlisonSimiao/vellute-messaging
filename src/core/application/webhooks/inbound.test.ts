import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";

vi.mock("@/core/infrastructure/logging/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { applyMetaEvent } from "./inbound";
import type { NormalizedMetaEvent } from "./meta";

const findFirst = vi.fn();
const update = vi.fn();
const prisma = { message: { findFirst, update } } as unknown as PrismaClient;

function statusEvent(status: Record<string, unknown>): NormalizedMetaEvent {
  return {
    dedupeKey: "dedupe",
    objectType: "whatsapp_business_account",
    ignored: false,
    kind: "status",
    occurredAt: new Date("2026-12-15T12:00:00Z"),
    payload: { kind: "status", status },
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("applyMetaEvent — status", () => {
  it("grava status e pricing quando o status avança", async () => {
    findFirst.mockResolvedValue({ id: "msg-1", status: "SENT" });

    await applyMetaEvent(
      prisma,
      statusEvent({
        id: "wamid.1",
        status: "delivered",
        pricing: { billable: true, category: "utility", model: "PMP", type: "regular" },
      }),
    );

    expect(update).toHaveBeenCalledWith({
      where: { id: "msg-1" },
      data: expect.objectContaining({
        status: "DELIVERED",
        pricingBillable: true,
        pricingCategory: "utility",
        pricingModel: "PMP",
        pricingType: "regular",
      }),
    });
  });

  it("grava só o pricing quando o evento chega fora de ordem", async () => {
    findFirst.mockResolvedValue({ id: "msg-1", status: "READ" });

    await applyMetaEvent(
      prisma,
      statusEvent({
        id: "wamid.1",
        status: "sent",
        pricing: { billable: false, category: "service", model: "PMP", type: "free_customer_service" },
      }),
    );

    expect(update).toHaveBeenCalledWith({
      where: { id: "msg-1" },
      data: {
        pricingBillable: false,
        pricingCategory: "service",
        pricingModel: "PMP",
        pricingType: "free_customer_service",
      },
    });
  });

  it("não grava nada quando o evento fora de ordem não tem pricing", async () => {
    findFirst.mockResolvedValue({ id: "msg-1", status: "READ" });

    await applyMetaEvent(prisma, statusEvent({ id: "wamid.1", status: "delivered" }));

    expect(update).not.toHaveBeenCalled();
  });

  it("não apaga pricing já gravado quando o novo evento não traz o objeto", async () => {
    findFirst.mockResolvedValue({ id: "msg-1", status: "DELIVERED" });

    await applyMetaEvent(prisma, statusEvent({ id: "wamid.1", status: "read" }));

    const data = update.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.status).toBe("READ");
    expect(Object.keys(data).some((key) => key.startsWith("pricing"))).toBe(false);
  });
});
