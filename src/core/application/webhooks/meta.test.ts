import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  classifyInboundBody,
  isMetaChallengeValid,
  isValidMetaSignature,
  metaWebhookEnvelopeSchema,
  normalizeMetaPayload,
  toE164,
} from "./meta";

const messageEnvelope = {
  object: "whatsapp_business_account",
  entry: [
    {
      id: "waba-1",
      time: 1796600000,
      changes: [
        {
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            metadata: {
              display_phone_number: "15550001111",
              phone_number_id: "phone-1",
            },
            contacts: [
              { profile: { name: "Ana" }, wa_id: "5511999999999" },
            ],
            messages: [
              {
                from: "5511999999999",
                id: "wamid.1",
                timestamp: "1796600000",
                type: "text",
                text: { body: "STOP" },
              },
            ],
          },
        },
      ],
    },
  ],
};

describe("meta webhook normalization", () => {
  it("classifies opt-out and opt-in keywords after normalization", () => {
    expect(classifyInboundBody("  Parar! ")).toBe("OPT_OUT");
    expect(classifyInboundBody("stop.")).toBe("OPT_OUT");
    expect(classifyInboundBody("Voltar")).toBe("OPT_IN");
    expect(classifyInboundBody("start")).toBe("OPT_IN");
    expect(classifyInboundBody("Ola, tudo bem?")).toBe("OTHER");
    expect(classifyInboundBody("nao quero parar agora")).toBe("OTHER");
  });

  it("não trata CANCELAR como opt-out (paciente pode querer cancelar a consulta)", () => {
    expect(classifyInboundBody("Cancelar")).toBe("OTHER");
    expect(classifyInboundBody("CANCELAR!")).toBe("OTHER");
    expect(classifyInboundBody("Sair")).toBe("OPT_OUT");
  });

  it("stores only classification and identifiers for inbound messages", () => {
    const envelope = metaWebhookEnvelopeSchema.parse(messageEnvelope);
    const events = normalizeMetaPayload(envelope);

    expect(events).toHaveLength(1);
    const serialized = JSON.stringify(events[0].payload);

    expect(events[0].ignored).toBe(false);
    expect(events[0].kind).toBe("message");
    expect(events[0].senderE164).toBe("+5511999999999");
    expect(events[0].payload).toMatchObject({
      kind: "message",
      phoneNumberId: "phone-1",
      message: {
        id: "wamid.1",
        type: "text",
        classification: "OPT_OUT",
      },
    });
    expect(serialized).not.toContain("5511999999999");
    expect(serialized).not.toContain("Ana");
    expect(serialized).not.toContain("STOP");
    expect(serialized).not.toContain("15550001111");
  });

  it("produces a stable dedupe key for the same event", () => {
    const envelope = metaWebhookEnvelopeSchema.parse(messageEnvelope);

    const first = normalizeMetaPayload(envelope);
    const second = normalizeMetaPayload(envelope);

    expect(first[0].dedupeKey).toBe(second[0].dedupeKey);
  });

  it("changes the dedupe key when the message id changes", () => {
    const other = structuredClone(messageEnvelope);
    other.entry[0].changes[0].value.messages[0].id = "wamid.2";

    const first = normalizeMetaPayload(
      metaWebhookEnvelopeSchema.parse(messageEnvelope),
    );
    const second = normalizeMetaPayload(
      metaWebhookEnvelopeSchema.parse(other),
    );

    expect(first[0].dedupeKey).not.toBe(second[0].dedupeKey);
  });

  it("sanitizes status events and keeps the error code and text", () => {
    const envelope = metaWebhookEnvelopeSchema.parse({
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
                    id: "wamid.1",
                    status: "failed",
                    timestamp: "1796600001",
                    recipient_id: "5511999999999",
                    errors: [
                      {
                        code: 131026,
                        title: "Message undeliverable",
                        message: "Message failed to send to 5511999999999",
                        error_data: { details: "5511999999999" },
                      },
                    ],
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const events = normalizeMetaPayload(envelope);
    const serialized = JSON.stringify(events[0].payload);

    expect(events[0].payload).toMatchObject({
      kind: "status",
      status: {
        id: "wamid.1",
        status: "failed",
        errorCode: 131026,
        errorTitle: "Message undeliverable",
        errorMessage: "Message failed to send to [redacted:number]",
      },
    });
    expect(events[0].kind).toBe("status");
    expect(serialized).not.toContain("5511999999999");
  });

  it("guarda o pricing da Meta no evento de status", () => {
    const envelope = metaWebhookEnvelopeSchema.parse({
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
                    id: "wamid.1",
                    status: "delivered",
                    timestamp: "1796600002",
                    recipient_id: "5511999999999",
                    pricing: {
                      billable: true,
                      pricing_model: "PMP",
                      category: "utility",
                      type: "regular",
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const events = normalizeMetaPayload(envelope);

    expect(events[0].payload).toMatchObject({
      status: {
        id: "wamid.1",
        status: "delivered",
        pricing: { billable: true, category: "utility", model: "PMP", type: "regular" },
      },
    });
    expect(JSON.stringify(events[0].payload)).not.toContain("5511999999999");
  });

  it("não inclui pricing quando a Meta não envia o objeto", () => {
    const envelope = metaWebhookEnvelopeSchema.parse({
      object: "whatsapp_business_account",
      entry: [
        {
          id: "waba-1",
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: "phone-1" },
                statuses: [{ id: "wamid.1", status: "sent", timestamp: "1796600001" }],
              },
            },
          ],
        },
      ],
    });

    const events = normalizeMetaPayload(envelope);
    const status = (events[0].payload as { status: Record<string, unknown> }).status;

    expect(status).not.toHaveProperty("pricing");
  });

  it("marks unknown fields as ignored and keeps the payload sanitized", () => {
    const envelope = metaWebhookEnvelopeSchema.parse({
      object: "whatsapp_business_account",
      entry: [
        {
          id: "waba-1",
          changes: [
            {
              field: "some_future_field",
              value: { from: "5511999999999", note: "texto livre" },
            },
          ],
        },
      ],
    });

    const events = normalizeMetaPayload(envelope);

    expect(events).toHaveLength(1);
    expect(events[0].ignored).toBe(true);
    expect(JSON.stringify(events[0].payload)).not.toContain("5511999999999");
  });
});

describe("phone normalization", () => {
  it("normalizes Meta identifiers to E.164", () => {
    expect(toE164("5511999999999")).toBe("+5511999999999");
    expect(toE164("+55 11 99999-9999")).toBe("+5511999999999");
    expect(toE164("abc")).toBeUndefined();
    expect(toE164("")).toBeUndefined();
  });
});

describe("meta webhook security", () => {
  const secret = "app-secret";
  const body = new TextEncoder().encode('{"object":"whatsapp_business_account"}');

  it("accepts a valid sha256 signature over the raw body", () => {
    const signature = createHmac("sha256", secret).update(body).digest("hex");

    expect(isValidMetaSignature(body, `sha256=${signature}`, secret)).toBe(true);
  });

  it("rejects a tampered body, a missing header and a malformed signature", () => {
    const signature = createHmac("sha256", secret).update(body).digest("hex");

    expect(
      isValidMetaSignature(
        new TextEncoder().encode('{"object":"other"}'),
        `sha256=${signature}`,
        secret,
      ),
    ).toBe(false);
    expect(isValidMetaSignature(body, null, secret)).toBe(false);
    expect(isValidMetaSignature(body, "sha256=abc", secret)).toBe(false);
  });

  it("compares the verification token without leaking the value", () => {
    expect(isMetaChallengeValid("verify-me", "verify-me")).toBe(true);
    expect(isMetaChallengeValid("wrong", "verify-me")).toBe(false);
    expect(isMetaChallengeValid(null, "verify-me")).toBe(false);
  });
});
