import type { PrismaClient } from "@prisma/client";
import { logger } from "@/core/infrastructure/logging/logger";
import type { NormalizedMetaEvent } from "./meta";

export type MetaEventOutcome =
  | { status: "PROCESSED" | "IGNORED"; error?: string }
  | null;

const STATUS_RANK: Record<string, number> = {
  QUEUED: 0,
  DISPATCHING: 1,
  SENT: 2,
  DELIVERED: 3,
  READ: 4,
  FAILED: 90,
  CANCELED: 90,
  UNKNOWN: 50,
};

function mapMetaStatus(status: string): "SENT" | "DELIVERED" | "READ" | "FAILED" | null {
  switch (status) {
    case "sent":
      return "SENT";
    case "delivered":
      return "DELIVERED";
    case "read":
      return "READ";
    case "failed":
      return "FAILED";
    default:
      return null;
  }
}

type StatusPricingPayload = {
  billable?: unknown;
  category?: unknown;
  model?: unknown;
  type?: unknown;
};

/** Campos de cobrança presentes no evento; ausentes não sobrescrevem o que já foi gravado. */
function pricingData(pricing: StatusPricingPayload | undefined): Record<string, unknown> {
  if (!pricing) return {};
  const data: Record<string, unknown> = {};
  if (typeof pricing.billable === "boolean") data.pricingBillable = pricing.billable;
  if (typeof pricing.category === "string") data.pricingCategory = pricing.category;
  if (typeof pricing.model === "string") data.pricingModel = pricing.model;
  if (typeof pricing.type === "string") data.pricingType = pricing.type;
  return data;
}

async function applyStatusEvent(
  prisma: PrismaClient,
  event: NormalizedMetaEvent,
): Promise<MetaEventOutcome> {
  const payload = event.payload as {
    status?: {
      id?: unknown;
      status?: unknown;
      errorCode?: unknown;
      errorTitle?: unknown;
      errorMessage?: unknown;
      timestamp?: unknown;
      pricing?: StatusPricingPayload;
    };
  };
  const statusPayload = payload.status;
  const wamid = typeof statusPayload?.id === "string" ? statusPayload.id : undefined;
  const rawStatus = typeof statusPayload?.status === "string" ? statusPayload.status : undefined;
  if (!wamid || !rawStatus) return { status: "IGNORED", error: "status_payload_invalid" };

  const mapped = mapMetaStatus(rawStatus);
  if (!mapped) return { status: "PROCESSED" }; // unknown status type, acknowledge

  const message = await prisma.message.findFirst({
    where: { wamid },
    select: { id: true, status: true },
  });
  if (!message) {
    logger.info({ wamid, status: mapped }, "status event for unknown message");
    return { status: "IGNORED", error: "message_not_found" };
  }

  const pricing = pricingData(statusPayload?.pricing);
  const hasPricing = Object.keys(pricing).length > 0;

  const currentRank = STATUS_RANK[message.status] ?? -1;
  const nextRank = STATUS_RANK[mapped] ?? -1;
  // Monotonic: never regress delivered/read back to sent etc. FAILED is terminal-ish.
  // A cobrança é aplicada mesmo quando o status não avança (eventos fora de ordem).
  const keepStatus =
    (mapped !== "FAILED" && currentRank >= nextRank) ||
    (message.status === "FAILED" && mapped !== "FAILED");
  if (keepStatus) {
    if (hasPricing) {
      await prisma.message.update({ where: { id: message.id }, data: pricing as never });
    }
    return { status: "PROCESSED" };
  }

  const occurredAt = event.occurredAt ?? new Date();
  const data: Record<string, unknown> = { status: mapped, ...pricing };
  if (mapped === "SENT") data.sentAt = occurredAt;
  if (mapped === "DELIVERED") data.deliveredAt = occurredAt;
  if (mapped === "READ") data.readAt = occurredAt;
  if (mapped === "FAILED") {
    data.failedAt = occurredAt;
    if (typeof statusPayload?.errorCode === "number") {
      data.providerErrorCode = String(statusPayload.errorCode);
    }
    if (typeof statusPayload?.errorTitle === "string") {
      data.providerErrorTitle = statusPayload.errorTitle;
    }
    if (typeof statusPayload?.errorMessage === "string") {
      data.providerErrorMessage = statusPayload.errorMessage;
    }
  }

  await prisma.message.update({ where: { id: message.id }, data: data as never });
  return { status: "PROCESSED" };
}

/**
 * Applies the side effects of a Meta event. Returns `null` when the event has no
 * handler yet and must stay `RECEIVED` for a future processing stage.
 *
 * Inbound content never reaches this function: only the classification, the
 * sender (kept in memory) and Meta identifiers are available (ADR-0015).
 */
export async function applyMetaEvent(
  prisma: PrismaClient,
  event: NormalizedMetaEvent,
): Promise<MetaEventOutcome> {
  if (event.kind === "status") return applyStatusEvent(prisma, event);
  if (event.kind !== "message") return null;

  if (!event.phoneNumberId || !event.senderE164) {
    return { status: "IGNORED", error: "inbound_identifiers_missing" };
  }

  const connection = await prisma.whatsAppConnection.findFirst({
    where: { phoneNumberId: event.phoneNumberId },
    select: { organizationId: true },
  });

  if (!connection) {
    logger.info(
      { phoneNumberId: event.phoneNumberId },
      "inbound event without connection",
    );
    return { status: "IGNORED", error: "connection_not_found" };
  }

  const occurredAt = event.occurredAt ?? new Date();
  const tenants = await prisma.tenant.findMany({
    where: { organizationId: connection.organizationId },
    select: { id: true },
  });
  const tenantIds = tenants.map((tenant) => tenant.id);

  if (tenantIds.length === 0) {
    logger.warn(
      { organizationId: connection.organizationId },
      "inbound event without tenants",
    );
    return { status: "PROCESSED" };
  }

  // O número é compartilhado por todos os tenants da organização: o consentimento
  // vale para o canal inteiro (STOP bloqueia qualquer envio daquele número).
  if (event.classification === "OPT_OUT" || event.classification === "OPT_IN") {
    const optOut = event.classification === "OPT_OUT";

    if (optOut) {
      await prisma.channelSuppression.upsert({
        where: {
          organizationId_phoneE164: {
            organizationId: connection.organizationId,
            phoneE164: event.senderE164,
          },
        },
        create: {
          organizationId: connection.organizationId,
          phoneE164: event.senderE164,
          source: "WHATSAPP_REPLY",
        },
        update: { source: "WHATSAPP_REPLY" },
      });
    } else {
      await prisma.channelSuppression.deleteMany({
        where: {
          organizationId: connection.organizationId,
          phoneE164: event.senderE164,
        },
      });
    }

    await prisma.contact.updateMany({
      where: { tenantId: { in: tenantIds }, phoneE164: event.senderE164 },
      data: optOut
        ? {
            optInStatus: "OPTED_OUT",
            optInSource: "WHATSAPP_REPLY",
            optOutAt: occurredAt,
            lastInboundAt: occurredAt,
          }
        : {
            optInStatus: "OPTED_IN",
            optInSource: "WHATSAPP_REPLY",
            optInAt: occurredAt,
            lastInboundAt: occurredAt,
          },
    });

    return { status: "PROCESSED" };
  }

  // Demais mensagens não são atribuíveis a uma clínica quando o número é
  // compartilhado; só atualizamos contatos que já existem (sem criar novos).
  await prisma.contact.updateMany({
    where: { tenantId: { in: tenantIds }, phoneE164: event.senderE164 },
    data: { lastInboundAt: occurredAt },
  });

  return { status: "PROCESSED" };
}
