import { afterEach, describe, expect, it, vi } from "vitest";
import { ContactError, lookupContact, setContactConsent } from "./contacts";

const organizationId = "11111111-1111-4111-8111-111111111111";
const tenantId = "22222222-2222-4222-8222-222222222222";
const phoneE164 = "+5511999999999";
const now = new Date("2026-12-15T12:00:00Z");

const db = {
  tenant: { findFirst: vi.fn() },
  channelSuppression: { findUnique: vi.fn() },
  contact: { findUnique: vi.fn(), upsert: vi.fn() },
};
const client = db as never;

function contactRow(overrides: Record<string, unknown> = {}) {
  return {
    phoneE164,
    optInStatus: "OPTED_IN",
    optInSource: "CONSUMER_ASSERTED",
    optInAt: now,
    optOutAt: null,
    lastInboundAt: null,
    ...overrides,
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("setContactConsent", () => {
  it("registra opt-in afirmado pela clínica no tenant", async () => {
    db.tenant.findFirst.mockResolvedValue({ id: tenantId, organizationId });
    db.channelSuppression.findUnique.mockResolvedValue(null);
    db.contact.upsert.mockResolvedValue(contactRow());

    const view = await setContactConsent(
      { organizationId, tenantId, phoneE164, status: "opted_in", source: "consumer_asserted" },
      client,
      now,
    );

    expect(db.tenant.findFirst).toHaveBeenCalledWith({
      where: { id: tenantId, organizationId },
      select: { id: true, organizationId: true },
    });
    expect(db.contact.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId_phoneE164: { tenantId, phoneE164 } },
        update: { optInStatus: "OPTED_IN", optInSource: "CONSUMER_ASSERTED", optInAt: now },
      }),
    );
    expect(view).toMatchObject({
      phoneE164,
      optInStatus: "opted_in",
      optInSource: "consumer_asserted",
      suppressed: false,
    });
  });

  it("registra opt-out da clínica só no tenant, sem criar supressão do canal", async () => {
    db.tenant.findFirst.mockResolvedValue({ id: tenantId, organizationId });
    db.channelSuppression.findUnique.mockResolvedValue(null);
    db.contact.upsert.mockResolvedValue(
      contactRow({ optInStatus: "OPTED_OUT", optInSource: "MANUAL", optOutAt: now }),
    );

    const view = await setContactConsent(
      { organizationId, tenantId, phoneE164, status: "opted_out", source: "manual" },
      client,
      now,
    );

    expect(db.contact.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: { optInStatus: "OPTED_OUT", optInSource: "MANUAL", optOutAt: now },
      }),
    );
    expect(view.optInStatus).toBe("opted_out");
  });

  it("recusa opt-in quando o paciente pediu STOP no WhatsApp", async () => {
    db.tenant.findFirst.mockResolvedValue({ id: tenantId, organizationId });
    db.channelSuppression.findUnique.mockResolvedValue({ id: "suppression-1" });

    await expect(
      setContactConsent(
        { organizationId, tenantId, phoneE164, status: "opted_in", source: "consumer_asserted" },
        client,
        now,
      ),
    ).rejects.toMatchObject({ code: "recipient_opted_out" });
    expect(db.contact.upsert).not.toHaveBeenCalled();
  });

  it("aceita opt-out mesmo com supressão do canal ativa", async () => {
    db.tenant.findFirst.mockResolvedValue({ id: tenantId, organizationId });
    db.channelSuppression.findUnique.mockResolvedValue({ id: "suppression-1" });
    db.contact.upsert.mockResolvedValue(contactRow({ optInStatus: "OPTED_OUT", optOutAt: now }));

    const view = await setContactConsent(
      { organizationId, tenantId, phoneE164, status: "opted_out", source: "consumer_asserted" },
      client,
      now,
    );

    expect(view).toMatchObject({ optInStatus: "opted_out", suppressed: true });
  });

  it("não alcança tenant de outra organização", async () => {
    db.tenant.findFirst.mockResolvedValue(null);

    await expect(
      setContactConsent(
        { organizationId, tenantId, phoneE164, status: "opted_in", source: "consumer_asserted" },
        client,
        now,
      ),
    ).rejects.toBeInstanceOf(ContactError);
    expect(db.contact.upsert).not.toHaveBeenCalled();
  });
});

describe("lookupContact", () => {
  it("devolve unknown quando o contato não existe e informa a supressão", async () => {
    db.tenant.findFirst.mockResolvedValue({ id: tenantId, organizationId });
    db.contact.findUnique.mockResolvedValue(null);
    db.channelSuppression.findUnique.mockResolvedValue({ id: "suppression-1" });

    const view = await lookupContact({ organizationId, tenantId, phoneE164 }, client);

    expect(view).toEqual({
      phoneE164,
      optInStatus: "unknown",
      optInSource: null,
      optInAt: null,
      optOutAt: null,
      lastInboundAt: null,
      suppressed: true,
    });
  });

  it("consulta o contato só no tenant da organização autenticada", async () => {
    db.tenant.findFirst.mockResolvedValue({ id: tenantId, organizationId });
    db.contact.findUnique.mockResolvedValue(contactRow());
    db.channelSuppression.findUnique.mockResolvedValue(null);

    await lookupContact({ organizationId, tenantId, phoneE164 }, client);

    expect(db.contact.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId_phoneE164: { tenantId, phoneE164 } } }),
    );
    expect(db.channelSuppression.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId_phoneE164: { organizationId, phoneE164 } },
      }),
    );
  });
});
