import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const MAX_META_WEBHOOK_BYTES = 3 * 1024 * 1024;

export const metaWebhookEnvelopeSchema = z
  .object({
    object: z.string().min(1).max(100),
    entry: z
      .array(
        z
          .object({
            id: z.string().min(1).max(200),
            time: z
              .union([z.number().finite(), z.string().max(50)])
              .optional(),
            changes: z
              .array(
                z
                  .object({
                    field: z.string().min(1).max(100),
                    value: z.record(z.string(), z.unknown()),
                  })
                  .loose(),
              )
              .min(1)
              .max(100),
          })
          .loose(),
      )
      .min(1)
      .max(100),
  })
  .loose();

export type MetaWebhookEnvelope = z.infer<typeof metaWebhookEnvelopeSchema>;

export type InboundClassification = "OPT_OUT" | "OPT_IN" | "OTHER";

export type NormalizedMetaEvent = {
  dedupeKey: string;
  objectType: string;
  payload: Record<string, unknown>;
  ignored: boolean;
  kind: "message" | "status" | "other";
  phoneNumberId?: string;
  classification?: InboundClassification;
  /**
   * Sender in E.164, kept in memory for opt-in/opt-out handling only.
   * Never persisted in the webhook payload (ADR-0015).
   */
  senderE164?: string;
  occurredAt?: Date;
};

// "CANCELAR" ficou de fora de propósito: em avisos de agendamento o paciente usa a
// palavra para cancelar a consulta, e o opt-out bloquearia o número em todas as clínicas.
const OPT_OUT_KEYWORDS = new Set(["STOP", "SAIR", "PARAR"]);
const OPT_IN_KEYWORDS = new Set(["START", "VOLTAR"]);

const KNOWN_FIELDS = new Set([
  "messages",
  "account_update",
  "account_alerts",
  "business_capability_update",
  "business_status_update",
  "flows",
  "message_template_components_update",
  "message_template_quality_update",
  "message_template_status_update",
  "phone_number_quality_update",
  "security",
]);

const REDACTED_KEYS = new Set([
  "audio",
  "button",
  "contacts",
  "context",
  "customer_profile",
  "display_phone_number",
  "document",
  "errors",
  "from",
  "identity",
  "image",
  "interactive",
  "location",
  "media",
  "order",
  "profile",
  "reaction",
  "recipient_id",
  "referral",
  "sticker",
  "system",
  "text",
  "video",
]);

const MAX_REDACTION_DEPTH = 6;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function dedupe(parts: string[]): string {
  return createHash("sha256").update(parts.join("\u0000")).digest("hex");
}

export function toE164(value: string): string | undefined {
  const digits = value.replace(/\D/g, "");
  return digits.length > 0 ? `+${digits}` : undefined;
}

function occurredAt(value: unknown): Date | undefined {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
  return new Date(seconds * 1000);
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }

  if (isRecord(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(",")}}`;
  }

  return JSON.stringify(value) ?? "null";
}

function sanitizeUnknown(value: unknown, depth = 0): unknown {
  if (depth >= MAX_REDACTION_DEPTH) return "[truncated]";

  if (Array.isArray(value)) {
    return value
      .slice(0, 25)
      .map((item) => sanitizeUnknown(item, depth + 1));
  }

  if (!isRecord(value)) {
    if (typeof value === "string" && value.length > 200) {
      return `${value.slice(0, 200)}...`;
    }
    return value;
  }

  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (REDACTED_KEYS.has(key)) continue;
    result[key] = sanitizeUnknown(item, depth + 1);
  }
  return result;
}

export function classifyInboundBody(body: string): InboundClassification {
  const normalized = body
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase()
    .replace(/[.,!?;:]+$/g, "")
    .trim()
    .replace(/\s+/g, " ");

  if (OPT_OUT_KEYWORDS.has(normalized)) return "OPT_OUT";
  if (OPT_IN_KEYWORDS.has(normalized)) return "OPT_IN";
  return "OTHER";
}

function classifyMessage(message: Record<string, unknown>): InboundClassification {
  if (message.type !== "text") return "OTHER";

  const text = message.text;
  if (!isRecord(text) || typeof text.body !== "string") return "OTHER";

  return classifyInboundBody(text.body);
}

function phoneNumberId(value: Record<string, unknown>): string | undefined {
  const metadata = value.metadata;
  if (!isRecord(metadata)) return undefined;
  return asString(metadata.phone_number_id);
}

/** Limite de caracteres para os textos de erro vindos da Meta. */
const MAX_PROVIDER_ERROR_TEXT = 300;

/**
 * Remove números de telefone do texto do erro antes de persistir.
 * O `error_data.details` da Meta costuma trazer o destinatário, por isso só
 * `title` e `message` são aproveitados — e ainda passam por este scrub.
 */
function scrubProviderErrorText(value: string): string {
  return value
    .replace(/\+?\d{10,}/g, "[redacted:number]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_PROVIDER_ERROR_TEXT);
}

function statusError(status: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(status.errors) || status.errors.length === 0) {
    return {};
  }

  const first = status.errors[0];
  if (!isRecord(first)) return {};

  const code = typeof first.code === "number" ? first.code : null;
  const text = (key: "title" | "message") => {
    const value = first[key];
    return typeof value === "string" && value.trim()
      ? scrubProviderErrorText(value)
      : null;
  };

  return { errorCode: code, errorTitle: text("title"), errorMessage: text("message") };
}

const MAX_PRICING_TEXT = 64;

/**
 * Objeto `pricing` do status da Meta (`billable`, `category`, `pricing_model`, `type`).
 * Não contém dado pessoal; é guardado para conciliar a cobrança da Meta por mensagem.
 */
function statusPricing(status: Record<string, unknown>): Record<string, unknown> {
  const pricing = status.pricing;
  if (!isRecord(pricing)) return {};

  const text = (key: string) => {
    const value = asString(pricing[key]);
    return value ? value.slice(0, MAX_PRICING_TEXT) : null;
  };

  return {
    pricing: {
      billable: typeof pricing.billable === "boolean" ? pricing.billable : null,
      category: text("category"),
      model: text("pricing_model"),
      type: text("type"),
    },
  };
}

export function normalizeMetaPayload(
  envelope: MetaWebhookEnvelope,
): NormalizedMetaEvent[] {
  const events: NormalizedMetaEvent[] = [];

  for (const entry of envelope.entry) {
    for (const change of entry.changes) {
      const { field, value } = change;
      const base = {
        object: envelope.object,
        entryId: entry.id,
        field,
      };
      const phone = phoneNumberId(value);
      let handled = false;

      if (field === "messages" && Array.isArray(value.messages)) {
        for (const item of value.messages) {
          if (!isRecord(item)) continue;
          const id = asString(item.id);
          if (!id) continue;

          handled = true;
          const sender = asString(item.from);
          const occurred = occurredAt(item.timestamp);
          const classification = classifyMessage(item);
          events.push({
            dedupeKey: dedupe([envelope.object, entry.id, field, "message", id]),
            objectType: envelope.object,
            ignored: false,
            kind: "message",
            ...(phone ? { phoneNumberId: phone } : {}),
            classification,
            ...(sender ? { senderE164: toE164(sender) } : {}),
            ...(occurred ? { occurredAt: occurred } : {}),
            payload: {
              ...base,
              kind: "message",
              ...(phone ? { phoneNumberId: phone } : {}),
              message: {
                id,
                timestamp: asString(item.timestamp) ?? null,
                type: asString(item.type) ?? null,
                classification,
              },
            },
          });
        }
      }

      if (field === "messages" && Array.isArray(value.statuses)) {
        for (const item of value.statuses) {
          if (!isRecord(item)) continue;
          const id = asString(item.id);
          const status = asString(item.status);
          if (!id || !status) continue;

          handled = true;
          const timestamp = asString(item.timestamp) ?? "";
          events.push({
            dedupeKey: dedupe([
              envelope.object,
              entry.id,
              field,
              "status",
              id,
              status,
              timestamp,
            ]),
            objectType: envelope.object,
            ignored: false,
            kind: "status",
            ...(phone ? { phoneNumberId: phone } : {}),
            payload: {
              ...base,
              kind: "status",
              ...(phone ? { phoneNumberId: phone } : {}),
              status: {
                id,
                status,
                timestamp: timestamp || null,
                ...statusError(item),
                ...statusPricing(item),
              },
            },
          });
        }
      }

      if (!handled) {
        const sanitized = sanitizeUnknown(value);
        events.push({
          dedupeKey: dedupe([
            envelope.object,
            entry.id,
            field,
            stableStringify(sanitized),
            String(entry.time ?? ""),
          ]),
          objectType: envelope.object,
          ignored: !KNOWN_FIELDS.has(field),
          kind: "other",
          ...(phone ? { phoneNumberId: phone } : {}),
          payload: {
            ...base,
            kind: "other",
            value: sanitized,
          },
        });
      }
    }
  }

  return events;
}

export function isValidMetaSignature(
  rawBody: Uint8Array,
  signature: string | null,
  secret: string,
): boolean {
  const match = signature
    ? /^sha256=([a-f0-9]{64})$/i.exec(signature.trim())
    : null;
  if (!match) return false;

  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const supplied = Buffer.from(match[1], "hex");

  return (
    supplied.length === expected.length && timingSafeEqual(supplied, expected)
  );
}

export function isMetaChallengeValid(
  token: string | null,
  expected: string,
): boolean {
  if (!token) return false;

  const supplied = createHash("sha256").update(token).digest();
  const wanted = createHash("sha256").update(expected).digest();

  return timingSafeEqual(supplied, wanted);
}
