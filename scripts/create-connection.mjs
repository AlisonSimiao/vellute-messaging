import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { sealSecret } from "../src/core/shared/security/secret-box.ts";

const FAKE_TOKEN = "FAKE_META_ACCESS_TOKEN_FOR_LOCAL_DEVELOPMENT";

const orgExternalId = process.env.ORG_EXTERNAL_ID ?? "vellute";
const orgName = process.env.ORG_NAME ?? "Vellute";
const tenantExternalId = process.env.TENANT_EXTERNAL_ID ?? "clinica-demo";
const tenantName = process.env.TENANT_NAME ?? "Clinica Demo";
const wabaId = process.env.CONNECTION_WABA_ID ?? "1192580437055008";
const phoneNumberId =
  process.env.CONNECTION_PHONE_NUMBER_ID ?? "1482997044900064";
const displayPhoneNumber =
  process.env.CONNECTION_DISPLAY_PHONE ?? "+5511500000000";
const verifiedName = process.env.CONNECTION_VERIFIED_NAME ?? "Vellute Messaging";
const accessToken = process.env.CONNECTION_TOKEN ?? FAKE_TOKEN;
const isFakeToken = accessToken === FAKE_TOKEN;
const status =
  process.env.CONNECTION_STATUS ?? (isFakeToken ? "PENDING" : "CONNECTED");

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL não configurado.");
  process.exit(1);
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

const sealed = sealSecret(accessToken);

const organization = await prisma.organization.upsert({
  where: { externalId: orgExternalId },
  create: { externalId: orgExternalId, name: orgName },
  update: { name: orgName },
  select: { id: true },
});

const tenant = await prisma.tenant.upsert({
  where: {
    organizationId_externalId: {
      organizationId: organization.id,
      externalId: tenantExternalId,
    },
  },
  create: {
    organizationId: organization.id,
    externalId: tenantExternalId,
    name: tenantName,
  },
  update: { name: tenantName },
  select: { id: true },
});

const connection = await prisma.whatsAppConnection.upsert({
  where: {
    organizationId_phoneNumberId: {
      organizationId: organization.id,
      phoneNumberId,
    },
  },
  create: {
    organizationId: organization.id,
    wabaId,
    phoneNumberId,
    displayPhoneNumber,
    verifiedName,
    status,
    accessTokenCiphertext: sealed.ciphertext,
    accessTokenKeyId: sealed.keyId,
  },
  update: {
    wabaId,
    displayPhoneNumber,
    verifiedName,
    status,
    accessTokenCiphertext: sealed.ciphertext,
    accessTokenKeyId: sealed.keyId,
  },
  select: { id: true, status: true },
});

await prisma.$disconnect();
await pool.end();

console.log(
  JSON.stringify(
    {
      organizationId: organization.id,
      tenantId: tenant.id,
      connectionId: connection.id,
      connectionStatus: connection.status,
      phoneNumberId,
      wabaId,
      fakeToken: isFakeToken,
      note: isFakeToken
        ? "Token falso: o envio falhará até CONNECTION_TOKEN receber o token real da Meta."
        : "Token real recebido e cifrado; a validação com a Meta ainda não foi feita.",
    },
    null,
    2,
  ),
);
