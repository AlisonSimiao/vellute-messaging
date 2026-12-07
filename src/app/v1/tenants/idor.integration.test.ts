import "dotenv/config";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as createOrganization } from "@/app/v1/admin/organizations/route";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { createHmacSignature } from "@/core/shared/security/hmac";
import { sealSecret } from "@/core/shared/security/secret-box";
import { GET as getTenant, PATCH as patchTenant } from "./[tenantId]/route";
import { GET as listTenants, POST as upsertTenant } from "./route";

const canRunAgainstDatabase =
  process.env.RUN_DB_TESTS === "1" &&
  Boolean(
    process.env.DATABASE_URL &&
      process.env.ENCRYPTION_MASTER_KEY &&
      process.env.ENCRYPTION_KEY_ID,
  );

const databaseSuite = canRunAgainstDatabase ? describe : describe.skip;

interface SignedRequestOptions {
  body?: unknown;
  signedBody?: unknown;
  idempotencyKey?: string;
  timestampOffsetSeconds?: number;
}

databaseSuite("tenant API integration", () => {
  let prisma!: ReturnType<typeof getPrisma>;
  const suffix = randomUUID();

  let organizationAId: string;
  let organizationBId: string;
  let tenantAId: string;
  let tenantBId: string;
  let keyId: string;
  let secret: string;

  function signedRequest(
    method: "GET" | "POST" | "PATCH",
    path: string,
    options: SignedRequestOptions = {},
  ): Request {
    const bodyValue = options.body;
    const signedValue =
      "signedBody" in options ? options.signedBody : bodyValue;

    const body =
      bodyValue === undefined
        ? new Uint8Array()
        : new TextEncoder().encode(JSON.stringify(bodyValue));
    const signedBody =
      signedValue === undefined
        ? new Uint8Array()
        : new TextEncoder().encode(JSON.stringify(signedValue));

    const timestamp = String(
      Math.floor(Date.now() / 1000) + (options.timestampOffsetSeconds ?? 0),
    );
    const nonce = randomUUID();
    const idempotencyKey = options.idempotencyKey ?? null;
    const signature = createHmacSignature(secret, {
      method,
      pathWithQuery: path,
      timestamp,
      nonce,
      idempotencyKey,
      body: signedBody,
    });

    const headers: Record<string, string> = {
      "X-Messaging-Key-Id": keyId,
      "X-Messaging-Timestamp": timestamp,
      "X-Messaging-Nonce": nonce,
      "X-Messaging-Signature": signature,
    };

    if (bodyValue !== undefined) {
      headers["content-type"] = "application/json";
    }
    if (idempotencyKey) {
      headers["Idempotency-Key"] = idempotencyKey;
    }

    return new Request(`https://messaging.test${path}`, {
      method,
      headers,
      body: bodyValue === undefined ? undefined : new TextDecoder().decode(body),
    });
  }

  beforeAll(async () => {
    process.env.PLATFORM_KEY_ID ??= "platform_test";
    process.env.PLATFORM_SECRET ??= "platform_test_secret";

    prisma = getPrisma();

    const organizationA = await prisma.organization.create({
      data: { externalId: `idor-a-${suffix}`, name: "IDOR Organization A" },
    });
    const organizationB = await prisma.organization.create({
      data: { externalId: `idor-b-${suffix}`, name: "IDOR Organization B" },
    });

    organizationAId = organizationA.id;
    organizationBId = organizationB.id;

    const tenantA = await prisma.tenant.create({
      data: {
        organizationId: organizationAId,
        externalId: `idor-tenant-a-${suffix}`,
        name: "Tenant A",
      },
    });
    const tenantB = await prisma.tenant.create({
      data: {
        organizationId: organizationBId,
        externalId: `idor-tenant-b-${suffix}`,
        name: "Tenant B",
      },
    });

    tenantAId = tenantA.id;
    tenantBId = tenantB.id;

    keyId = `msg_test_${randomUUID().replaceAll("-", "")}`;
    secret = randomBytes(32).toString("base64url");
    const sealed = sealSecret(secret);

    await prisma.apiCredential.create({
      data: {
        organizationId: organizationAId,
        keyId,
        secretCiphertext: new Uint8Array(sealed.ciphertext),
        secretKeyId: sealed.keyId,
        label: "Integration test credential",
      },
    });
  }, 30_000);

  afterAll(async () => {
    if (!organizationAId || !organizationBId) {
      await prisma.$disconnect().catch(() => undefined);
      return;
    }

    const organizationIds = [organizationAId, organizationBId];

    await prisma.idempotencyRecord.deleteMany({
      where: { scope: { contains: organizationAId } },
    });
    await prisma.apiCredential.deleteMany({
      where: { organizationId: { in: organizationIds } },
    });
    await prisma.tenant.deleteMany({
      where: { organizationId: { in: organizationIds } },
    });
    await prisma.organization.deleteMany({
      where: { id: { in: organizationIds } },
    });
    await prisma
      .$executeRaw`
        DELETE FROM "rate_limit_counters"
        WHERE "key" LIKE ${`%${organizationAId}%`}
           OR "key" LIKE ${`%${organizationBId}%`}
      `
      .catch(() => undefined);
    await prisma.$disconnect();
  }, 30_000);

  it("lets organization A read its own tenant", async () => {
    const response = await getTenant(
      signedRequest("GET", `/v1/tenants/${tenantAId}`),
      { params: Promise.resolve({ tenantId: tenantAId }) },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: tenantAId,
      name: "Tenant A",
    });
  });

  it("returns 404 when organization A reads a tenant from organization B", async () => {
    const response = await getTenant(
      signedRequest("GET", `/v1/tenants/${tenantBId}`),
      { params: Promise.resolve({ tenantId: tenantBId }) },
    );

    expect(response.status).toBe(404);
  });

  it("does not update a tenant from another organization", async () => {
    const response = await patchTenant(
      signedRequest("PATCH", `/v1/tenants/${tenantBId}`, {
        body: { name: "Compromised" },
      }),
      { params: Promise.resolve({ tenantId: tenantBId }) },
    );

    expect(response.status).toBe(404);

    const tenantB = await prisma.tenant.findUniqueOrThrow({
      where: { id: tenantBId },
    });
    expect(tenantB.name).toBe("Tenant B");
  });

  it("does not list tenants from another organization", async () => {
    const response = await listTenants(
      signedRequest("GET", "/v1/tenants?limit=100"),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: Array<{ id: string }>;
    };
    const ids = body.data.map((tenant) => tenant.id);

    expect(ids).toContain(tenantAId);
    expect(ids).not.toContain(tenantBId);
  });

  it("upserts a tenant by externalId without changing its id", async () => {
    const externalId = `idor-upsert-${suffix}`;

    const created = await upsertTenant(
      signedRequest("POST", "/v1/tenants", {
        body: { externalId, name: "Upserted Tenant" },
        idempotencyKey: `upsert-first-${suffix}`,
      }),
    );
    expect(created.status).toBe(201);
    const createdTenant = (await created.json()) as { id: string };

    const updated = await upsertTenant(
      signedRequest("POST", "/v1/tenants", {
        body: { externalId, name: "Upserted Tenant Renamed" },
        idempotencyKey: `upsert-second-${suffix}`,
      }),
    );
    expect(updated.status).toBe(200);
    const updatedTenant = (await updated.json()) as {
      id: string;
      name: string;
    };

    expect(updatedTenant.id).toBe(createdTenant.id);
    expect(updatedTenant.name).toBe("Upserted Tenant Renamed");
  });

  it("rejects a request without a signature", async () => {
    const response = await getTenant(
      new Request(`https://messaging.test/v1/tenants/${tenantAId}`),
      { params: Promise.resolve({ tenantId: tenantAId }) },
    );

    expect(response.status).toBe(401);
  });

  it("rejects a stale timestamp", async () => {
    const response = await getTenant(
      signedRequest("GET", `/v1/tenants/${tenantAId}`, {
        timestampOffsetSeconds: -400,
      }),
      { params: Promise.resolve({ tenantId: tenantAId }) },
    );

    expect(response.status).toBe(401);
  });

  it("rejects a request whose body was altered after signing", async () => {
    const response = await patchTenant(
      signedRequest("PATCH", `/v1/tenants/${tenantAId}`, {
        body: { name: "Tampered" },
        signedBody: { name: "Signed" },
      }),
      { params: Promise.resolve({ tenantId: tenantAId }) },
    );

    expect(response.status).toBe(401);

    const tenantA = await prisma.tenant.findUniqueOrThrow({
      where: { id: tenantAId },
    });
    expect(tenantA.name).toBe("Tenant A");
  });

  it("does not let an organization credential call the admin API", async () => {
    const response = await createOrganization(
      signedRequest("POST", "/v1/admin/organizations", {
        body: { externalId: `idor-admin-${suffix}`, name: "Not Allowed" },
        idempotencyKey: `admin-attempt-${suffix}`,
      }),
    );

    expect(response.status).toBe(401);
  });
});
