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

  const currentRank = STATUS_RANK[message.status] ?? -1;
  const nextRank = STATUS_RANK[mapped] ?? -1;
  // Monotonic: never regress delivered/read back to sent etc. FAILED is terminal-ish.
  if (mapped !== "FAILED" && currentRank >= nextRank) {
    return { status: "PROCESSED" };
  }
  if (message.status === "FAILED" && mapped !== "FAILED") {
    return { status: "PROCESSED" };
  }

  const occurredAt = event.occurredAt ?? new Date();
  const data: Record<string, unknown> = { status: mapped };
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
    select: { tenantId: true },
  });

  if (!connection) {
    logger.info(
      { phoneNumberId: event.phoneNumberId },
      "inbound event without connection",
    );
    return { status: "IGNORED", error: "connection_not_found" };
  }

  const occurredAt = event.occurredAt ?? new Date();
  const inbound = { lastInboundAt: occurredAt };
  const update =
    event.classification === "OPT_OUT"
      ? {
          ...inbound,
          optInStatus: "OPTED_OUT" as const,
          optInSource: "WHATSAPP_REPLY" as const,
          optOutAt: occurredAt,
        }
      : event.classification === "OPT_IN"
        ? {
            ...inbound,
            optInStatus: "OPTED_IN" as const,
            optInSource: "WHATSAPP_REPLY" as const,
            optInAt: occurredAt,
          }
        : inbound;

  await prisma.contact.upsert({
    where: {
      tenantId_phoneE164: {
        tenantId: connection.tenantId,
        phoneE164: event.senderE164,
      },
    },
    create: {
      tenantId: connection.tenantId,
      phoneE164: event.senderE164,
      ...update,
    },
    update,
  });

  return { status: "PROCESSED" };
}
