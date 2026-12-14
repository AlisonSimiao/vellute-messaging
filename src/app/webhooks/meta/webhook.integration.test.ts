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
  let secondTenantId = "";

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

    // Segundo tenant da mesma organização: o STOP vale para o número inteiro.
    const secondTenant = await prisma.tenant.create({
      data: {
        organizationId,
        externalId: `tenant-b-${randomUUID()}`,
        name: "Integration Tenant B",
      },
    });
    secondTenantId = secondTenant.id;

    const sealed = sealSecret("integration_fake_token");
    await prisma.whatsAppConnection.create({
      data: {
        organizationId,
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
    await prisma.channelSuppression
      .deleteMany({ where: { organizationId } })
      .catch(() => undefined);
    await prisma.contact
      .deleteMany({ where: { tenantId: { in: [tenantId, secondTenantId] } } })
      .catch(() => undefined);
    await prisma.whatsAppConnection
      .deleteMany({ where: { organizationId } })
      .catch(() => undefined);
    await prisma.tenant
      .deleteMany({ where: { id: { in: [tenantId, secondTenantId] } } })
      .catch(() => undefined);
    await prisma.organization
      .deleteMany({ where: { id: organizationId } })
      .catch(() => undefined);
    await prisma.$disconnect();
  }, 30_000);

  it("stores the event once, ignores the replay and records the opt-out for every tenant", async () => {
    const body = messageBody();

    // O inbound não cria contato (não sabe a qual clínica a conversa pertence);
    // o STOP atualiza os contatos que já existem nos tenants da organização.
    await prisma.contact.createMany({
      data: [tenantId, secondTenantId].map((id) => ({
        tenantId: id,
        phoneE164: `+${sender}`,
        optInStatus: "OPTED_IN" as const,
        optInSource: "CONSUMER_ASSERTED" as const,
      })),
    });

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

    for (const id of [tenantId, secondTenantId]) {
      const contact = await prisma.contact.findUnique({
        where: { tenantId_phoneE164: { tenantId: id, phoneE164: `+${sender}` } },
      });
      expect(contact).not.toBeNull();
      expect(contact?.optInStatus).toBe("OPTED_OUT");
      expect(contact?.optInSource).toBe("WHATSAPP_REPLY");
      expect(contact?.optOutAt).toBeInstanceOf(Date);
      expect(contact?.lastInboundAt).toBeInstanceOf(Date);
    }

    const suppression = await prisma.channelSuppression.findUnique({
      where: {
        organizationId_phoneE164: {
          organizationId,
          phoneE164: `+${sender}`,
        },
      },
    });
    expect(suppression).not.toBeNull();
    expect(suppression?.source).toBe("WHATSAPP_REPLY");

    await prisma.webhookEvent.deleteMany({
      where: { payload: { path: ["message", "id"], equals: messageId } },
    });
    await prisma.contact.deleteMany({
      where: { tenantId: { in: [tenantId, secondTenantId] } },
    });
    await prisma.channelSuppression.deleteMany({ where: { organizationId } });
  });

  it("acks a status event for an unknown message and marks it ignored", async () => {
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
    expect(stored[0].status).toBe("IGNORED");

    await prisma.webhookEvent.deleteMany({
      where: { payload: { path: ["status", "id"], equals: statusMessageId } },
    });
  });
});
