import "dotenv/config";
import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { sealSecret } from "@/core/shared/security/secret-box";
import { POST } from "./route";

const canRunAgainstDatabase =
  process.env.RUN_DB_TESTS === "1" &&
  Boolean(
    process.env.DATABASE_URL &&
      process.env.ENCRYPTION_MASTER_KEY &&
      process.env.ENCRYPTION_KEY_ID,
  );

const databaseSuite = canRunAgainstDatabase ? describe : describe.skip;

databaseSuite("meta webhook persistence", () => {
  const appSecret = "integration_meta_app_secret";
  const entryId = `waba-${randomUUID()}`;
  const phoneNumberId = `phone-${randomUUID()}`;
  const sender = `55119${Math.floor(10000000 + Math.random() * 89999999)}`;
  const messageId = `wamid.${randomUUID()}`;
  const statusMessageId = `wamid.status.${randomUUID()}`;

  let prisma!: ReturnType<typeof getPrisma>;
  let organizationId = "";
  let tenantId = "";

  function signedBody(body: string): Request {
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

  function messageBody(): string {
    return JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          id: entryId,
          time: 1796600000,
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: phoneNumberId },
                contacts: [{ profile: { name: "Ana" }, wa_id: sender }],
                messages: [
                  {
                    from: sender,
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
  }

  beforeAll(async () => {
    process.env.META_APP_SECRET = appSecret;
    process.env.META_VERIFY_TOKEN = "integration_verify_token";
    prisma = getPrisma();

    const organization = await prisma.organization.create({
      data: {
        externalId: `org-${randomUUID()}`,
        name: "Integration Org",
      },
    });
    organizationId = organization.id;

    const tenant = await prisma.tenant.create({
      data: {
        organizationId,
        externalId: `tenant-${randomUUID()}`,
        name: "Integration Tenant",
      },
    });
    tenantId = tenant.id;

    const sealed = sealSecret("integration_fake_token");
    await prisma.whatsAppConnection.create({
      data: {
        tenantId,
        wabaId: entryId,
        phoneNumberId,
        displayPhoneNumber: "+5511500000000",
        status: "PENDING",
        accessTokenCiphertext: new Uint8Array(sealed.ciphertext),
        accessTokenKeyId: sealed.keyId,
      },
    });
  });

  afterAll(async () => {
    await prisma.contact.deleteMany({ where: { tenantId } }).catch(() => undefined);
    await prisma.whatsAppConnection
      .deleteMany({ where: { tenantId } })
      .catch(() => undefined);
    await prisma.tenant.deleteMany({ where: { id: tenantId } }).catch(() => undefined);
    await prisma.organization
      .deleteMany({ where: { id: organizationId } })
      .catch(() => undefined);
    await prisma.$disconnect();
  }, 30_000);

  it("stores the event once, ignores the replay and records the opt-out", async () => {
    const body = messageBody();

    const first = await POST(signedBody(body));
    expect(first.status).toBe(200);
    await expect(first.json()).resolves.toMatchObject({ inserted: 1, processed: 1 });

    const second = await POST(signedBody(body));
    expect(second.status).toBe(200);
    await expect(second.json()).resolves.toMatchObject({ inserted: 0 });

    const events = await prisma.webhookEvent.findMany({
      where: { payload: { path: ["message", "id"], equals: messageId } },
      select: { payload: true, status: true },
    });
    expect(events).toHaveLength(1);
    expect(events[0].status).toBe("PROCESSED");

    const serialized = JSON.stringify(events[0].payload);
    expect(serialized).toContain(messageId);
    expect(serialized).toContain("OPT_OUT");
    expect(serialized).not.toContain(sender);
    expect(serialized).not.toContain("SAIR");

    const contact = await prisma.contact.findUnique({
      where: { tenantId_phoneE164: { tenantId, phoneE164: `+${sender}` } },
    });
    expect(contact).not.toBeNull();
    expect(contact?.optInStatus).toBe("OPTED_OUT");
    expect(contact?.optInSource).toBe("WHATSAPP_REPLY");
    expect(contact?.optOutAt).toBeInstanceOf(Date);
    expect(contact?.lastInboundAt).toBeInstanceOf(Date);

    await prisma.webhookEvent.deleteMany({
      where: { payload: { path: ["message", "id"], equals: messageId } },
    });
    await prisma.contact.deleteMany({ where: { tenantId } });
  });

  it("keeps a status event pending without failing the request", async () => {
    const body = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          id: entryId,
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: phoneNumberId },
                statuses: [
                  {
                    id: statusMessageId,
                    status: "delivered",
                    timestamp: "1796600200",
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const response = await POST(signedBody(body));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      inserted: 1,
      processed: 0,
    });

    const stored = await prisma.webhookEvent.findMany({
      where: { payload: { path: ["status", "id"], equals: statusMessageId } },
      select: { status: true },
    });
    expect(stored).toHaveLength(1);
    expect(stored[0].status).toBe("RECEIVED");

    await prisma.webhookEvent.deleteMany({
      where: { payload: { path: ["status", "id"], equals: statusMessageId } },
    });
  });
});
