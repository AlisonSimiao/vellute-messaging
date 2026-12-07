import type { Prisma } from "@prisma/client";
import {
  isMetaChallengeValid,
  isValidMetaSignature,
  MAX_META_WEBHOOK_BYTES,
  metaWebhookEnvelopeSchema,
  normalizeMetaPayload,
} from "@/core/application/webhooks/meta";
import { applyMetaEvent } from "@/core/application/webhooks/inbound";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { logger } from "@/core/infrastructure/logging/logger";
import { problem } from "@/core/shared/http/problem";
import { readRequestBody } from "@/core/shared/http/request";

function missingConfiguration(): Response {
  logger.error("meta webhook is not configured");
  return problem(503, "service_unavailable", "Service is not configured");
}

export async function GET(request: Request): Promise<Response> {
  const verifyToken = process.env.META_VERIFY_TOKEN;
  if (!verifyToken) return missingConfiguration();

  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  const tokenMatches = isMetaChallengeValid(token, verifyToken);
  const userAgent = request.headers.get("user-agent");

  if (mode !== "subscribe" || !challenge || !tokenMatches) {
    logger.info(
      {
        mode,
        verifyTokenPresent: Boolean(token),
        verifyTokenLength: token?.length ?? 0,
        verifyTokenMatches: tokenMatches,
        challengePresent: Boolean(challenge),
        userAgent,
        path: url.pathname,
      },
      "meta webhook verification rejected",
    );

    return problem(403, "forbidden", "Webhook verification failed");
  }

  logger.info({ userAgent, path: url.pathname }, "meta webhook verified");

  return new Response(challenge, {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export async function POST(request: Request): Promise<Response> {
  const appSecret = process.env.META_APP_SECRET;
  if (!appSecret) return missingConfiguration();

  const bodyResult = await readRequestBody(request, MAX_META_WEBHOOK_BYTES);
  if ("response" in bodyResult) return bodyResult.response;

  if (
    !isValidMetaSignature(
      bodyResult.body,
      request.headers.get("x-hub-signature-256"),
      appSecret,
    )
  ) {
    return problem(401, "invalid_signature", "Webhook signature is invalid");
  }

  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bodyResult.body));
  } catch {
    return problem(400, "invalid_json", "Request body must be valid JSON");
  }

  const parsed = metaWebhookEnvelopeSchema.safeParse(value);
  if (!parsed.success) {
    return problem(
      400,
      "invalid_payload",
      "Request body is not a Meta webhook envelope",
    );
  }

  const events = normalizeMetaPayload(parsed.data);
  if (events.length === 0) {
    return Response.json({ received: 0, inserted: 0, processed: 0 });
  }

  const prisma = getPrisma();

  try {
    const result = await prisma.webhookEvent.createMany({
      data: events.map((event) => ({
        provider: "META",
        dedupeKey: event.dedupeKey,
        objectType: event.objectType,
        payload: event.payload as Prisma.InputJsonValue,
        signatureValid: true,
        status: event.ignored ? "IGNORED" : "RECEIVED",
      })),
      skipDuplicates: true,
    });

    const processed = await applyPendingEvents(prisma, events);

    logger.info(
      { events: events.length, inserted: result.count, processed },
      "meta webhook received",
    );

    return Response.json({
      received: events.length,
      inserted: result.count,
      processed,
    });
  } catch (error) {
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "meta webhook persistence failed",
    );
    return problem(503, "service_unavailable", "Service is unavailable");
  }
}

async function applyPendingEvents(
  prisma: ReturnType<typeof getPrisma>,
  events: ReturnType<typeof normalizeMetaPayload>,
): Promise<number> {
  const pending = await prisma.webhookEvent.findMany({
    where: {
      dedupeKey: { in: events.map((event) => event.dedupeKey) },
      status: "RECEIVED",
    },
    select: { id: true, dedupeKey: true },
  });

  if (pending.length === 0) return 0;

  const byKey = new Map(events.map((event) => [event.dedupeKey, event]));
  let processed = 0;

  for (const row of pending) {
    const event = byKey.get(row.dedupeKey);
    if (!event) continue;

    try {
      const outcome = await applyMetaEvent(prisma, event);
      if (!outcome) continue;

      await prisma.webhookEvent.update({
        where: { id: row.id },
        data: {
          status: outcome.status,
          processedAt: new Date(),
          attempts: { increment: 1 },
          ...(outcome.error ? { lastError: outcome.error } : {}),
        },
      });

      if (outcome.status === "PROCESSED") processed += 1;
    } catch (error) {
      logger.error(
        {
          errorName: error instanceof Error ? error.name : "UnknownError",
          webhookEventId: row.id,
        },
        "meta webhook processing failed",
      );

      await prisma.webhookEvent
        .update({
          where: { id: row.id },
          data: {
            status: "FAILED",
            attempts: { increment: 1 },
            lastError: "processing_failed",
          },
        })
        .catch(() => undefined);
    }
  }

  return processed;
}
