import "dotenv/config";
import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { POST } from "./route";

const canRunAgainstDatabase =
  process.env.RUN_DB_TESTS === "1" && Boolean(process.env.DATABASE_URL);

const databaseSuite = canRunAgainstDatabase ? describe : describe.skip;

databaseSuite("meta webhook persistence", () => {
  const appSecret = "integration_meta_app_secret";
  const entryId = `waba-${randomUUID()}`;
  const messageId = `wamid.${randomUUID()}`;

  let prisma!: ReturnType<typeof getPrisma>;

  function signedRequest(): Request {
    const body = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          id: entryId,
          time: 1796600000,
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: "phone-integration" },
                messages: [
                  {
                    from: "5511999999999",
                    id: messageId,
                    timestamp: "1796600000",
                    type: "text",
                    text: { body: "SAIR" },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    const signature = createHmac("sha256", appSecret)
      .update(body)
      .digest("hex");

    return new Request("https://messaging.test/webhooks/meta", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": `sha256=${signature}`,
      },
      body,
    });
  }

  beforeAll(() => {
    process.env.META_APP_SECRET = appSecret;
    process.env.META_VERIFY_TOKEN = "integration_verify_token";
    prisma = getPrisma();
  });

  afterAll(async () => {
    await prisma
      .$executeRaw`DELETE FROM "webhook_events" WHERE "payload"->>'entryId' = ${entryId}`
      .catch(() => undefined);
    await prisma.$disconnect();
  }, 30_000);

  it("stores the event once and ignores the replay", async () => {
    const first = await POST(signedRequest());
    expect(first.status).toBe(200);
    await expect(first.json()).resolves.toMatchObject({ inserted: 1 });

    const second = await POST(signedRequest());
    expect(second.status).toBe(200);
    await expect(second.json()).resolves.toMatchObject({ inserted: 0 });

    const countRows = await prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS count
      FROM "webhook_events"
      WHERE "payload"->>'entryId' = ${entryId}
    `;
    const payloadRows = await prisma.$queryRaw<Array<{ payload: unknown }>>`
      SELECT "payload"
      FROM "webhook_events"
      WHERE "payload"->>'entryId' = ${entryId}
      LIMIT 1
    `;

    expect(Number(countRows[0].count)).toBe(1);
    const serialized = JSON.stringify(payloadRows[0].payload);
    expect(serialized).toContain(messageId);
    expect(serialized).toContain("OPT_OUT");
    expect(serialized).not.toContain("5511999999999");
    expect(serialized).not.toContain("SAIR");
  });
});
