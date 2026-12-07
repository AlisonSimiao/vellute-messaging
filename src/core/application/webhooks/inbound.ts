import type { PrismaClient } from "@prisma/client";
import { logger } from "@/core/infrastructure/logging/logger";
import type { NormalizedMetaEvent } from "./meta";

export type MetaEventOutcome =
  | { status: "PROCESSED" | "IGNORED"; error?: string }
  | null;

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
