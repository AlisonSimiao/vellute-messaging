import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  setContactConsent: vi.fn(),
  lookupContact: vi.fn(),
}));

vi.mock("@/core/application/security/auth", () => ({
  authorizeOrganization: vi.fn().mockResolvedValue({
    organizationId: "11111111-1111-4111-8111-111111111111",
  }),
}));

vi.mock("@/core/application/rate-limit/rate-limit", () => ({
  enforceOrganizationRateLimit: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/core/application/contacts/contacts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/core/application/contacts/contacts")>();
  return { ...actual, setContactConsent: mocks.setContactConsent, lookupContact: mocks.lookupContact };
});

vi.mock("@/core/infrastructure/logging/logger", () => ({
  logger: { error: vi.fn() },
}));

import { ContactError } from "@/core/application/contacts/contacts";
import { PUT as putConsent } from "./consent/route";
import { POST as lookup } from "./lookup/route";

const organizationId = "11111111-1111-4111-8111-111111111111";
const tenantId = "22222222-2222-4222-8222-222222222222";
const params = { params: Promise.resolve({ tenantId }) };

function jsonRequest(path: string, method: string, body: unknown): Request {
  return new Request(`https://messaging.test/v1/tenants/${tenantId}/contacts/${path}`, {
    method,
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("PUT /v1/tenants/{tenantId}/contacts/consent", () => {
  it("registra o consentimento com a organização autenticada e source padrão", async () => {
    mocks.setContactConsent.mockResolvedValue({ phoneE164: "+5511999999999", optInStatus: "opted_in" });

    const response = await putConsent(
      jsonRequest("consent", "PUT", { phoneE164: "+5511999999999", status: "opted_in" }),
      params,
    );

    expect(response.status).toBe(200);
    expect(mocks.setContactConsent).toHaveBeenCalledWith({
      organizationId,
      tenantId,
      phoneE164: "+5511999999999",
      status: "opted_in",
      source: "consumer_asserted",
    });
  });

  it("recusa telefone fora do E.164", async () => {
    const response = await putConsent(
      jsonRequest("consent", "PUT", { phoneE164: "(11) 99999-9999", status: "opted_in" }),
      params,
    );

    expect(response.status).toBe(400);
    expect(mocks.setContactConsent).not.toHaveBeenCalled();
  });

  it("recusa o campo force (só o paciente desfaz o STOP)", async () => {
    const response = await putConsent(
      jsonRequest("consent", "PUT", { phoneE164: "+5511999999999", status: "opted_in", force: true }),
      params,
    );

    expect(response.status).toBe(400);
  });

  it("responde 409 quando o paciente pediu STOP no WhatsApp", async () => {
    mocks.setContactConsent.mockRejectedValue(new ContactError("recipient_opted_out", "opted out"));

    const response = await putConsent(
      jsonRequest("consent", "PUT", { phoneE164: "+5511999999999", status: "opted_in" }),
      params,
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "recipient_opted_out" });
  });

  it("responde 404 para tenant de outra organização", async () => {
    mocks.setContactConsent.mockRejectedValue(new ContactError("tenant_not_found", "not found"));

    const response = await putConsent(
      jsonRequest("consent", "PUT", { phoneE164: "+5511999999999", status: "opted_out" }),
      params,
    );

    expect(response.status).toBe(404);
  });
});

describe("POST /v1/tenants/{tenantId}/contacts/lookup", () => {
  it("consulta pelo telefone no corpo", async () => {
    mocks.lookupContact.mockResolvedValue({ phoneE164: "+5511999999999", optInStatus: "unknown", suppressed: false });

    const response = await lookup(jsonRequest("lookup", "POST", { phoneE164: "+5511999999999" }), params);

    expect(response.status).toBe(200);
    expect(mocks.lookupContact).toHaveBeenCalledWith({
      organizationId,
      tenantId,
      phoneE164: "+5511999999999",
    });
  });

  it("responde 404 para tenant inválido sem consultar", async () => {
    const response = await lookup(
      new Request("https://messaging.test/v1/tenants/x/contacts/lookup", {
        method: "POST",
        body: JSON.stringify({ phoneE164: "+5511999999999" }),
      }),
      { params: Promise.resolve({ tenantId: "x" }) },
    );

    expect(response.status).toBe(404);
    expect(mocks.lookupContact).not.toHaveBeenCalled();
  });
});
