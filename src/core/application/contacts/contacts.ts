import type { OptInSource, Prisma } from "@prisma/client";
import { getPrisma } from "@/core/infrastructure/db/prisma";

type DbClient = Prisma.TransactionClient | ReturnType<typeof getPrisma>;

export const PHONE_E164_PATTERN = /^\+[1-9]\d{7,14}$/;

export type ConsentStatus = "opted_in" | "opted_out";
export type ConsentSource = "consumer_asserted" | "manual";

export type ContactErrorCode = "tenant_not_found" | "recipient_opted_out";

export class ContactError extends Error {
  constructor(
    public readonly code: ContactErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface ContactView {
  phoneE164: string;
  optInStatus: string;
  optInSource: string | null;
  optInAt: string | null;
  optOutAt: string | null;
  lastInboundAt: string | null;
  /** Opt-out do canal (STOP no WhatsApp): bloqueia o número em todos os tenants. */
  suppressed: boolean;
}

type ContactRow = {
  phoneE164: string;
  optInStatus: string;
  optInSource: string | null;
  optInAt: Date | null;
  optOutAt: Date | null;
  lastInboundAt: Date | null;
};

function toView(phoneE164: string, contact: ContactRow | null, suppressed: boolean): ContactView {
  return {
    phoneE164,
    optInStatus: (contact?.optInStatus ?? "UNKNOWN").toLowerCase(),
    optInSource: contact?.optInSource?.toLowerCase() ?? null,
    optInAt: contact?.optInAt?.toISOString() ?? null,
    optOutAt: contact?.optOutAt?.toISOString() ?? null,
    lastInboundAt: contact?.lastInboundAt?.toISOString() ?? null,
    suppressed,
  };
}

const CONTACT_SELECT = {
  phoneE164: true,
  optInStatus: true,
  optInSource: true,
  optInAt: true,
  optOutAt: true,
  lastInboundAt: true,
} as const;

async function findTenant(db: DbClient, organizationId: string, tenantId: string) {
  const tenant = await db.tenant.findFirst({
    where: { id: tenantId, organizationId },
    select: { id: true, organizationId: true },
  });
  if (!tenant) throw new ContactError("tenant_not_found", "Tenant was not found");
  return tenant;
}

async function isSuppressed(db: DbClient, organizationId: string, phoneE164: string) {
  const suppression = await db.channelSuppression.findUnique({
    where: { organizationId_phoneE164: { organizationId, phoneE164 } },
    select: { id: true },
  });
  return suppression !== null;
}

/** Consulta o consentimento de um telefone no tenant. Sem contato, devolve `unknown`. */
export async function lookupContact(
  input: { organizationId: string; tenantId: string; phoneE164: string },
  db: DbClient = getPrisma(),
): Promise<ContactView> {
  const tenant = await findTenant(db, input.organizationId, input.tenantId);
  const [contact, suppressed] = await Promise.all([
    db.contact.findUnique({
      where: { tenantId_phoneE164: { tenantId: tenant.id, phoneE164: input.phoneE164 } },
      select: CONTACT_SELECT,
    }),
    isSuppressed(db, tenant.organizationId, input.phoneE164),
  ]);
  return toView(input.phoneE164, contact, suppressed);
}

/**
 * Registra o consentimento afirmado pelo consumidor (a clínica) para um telefone.
 *
 * - `opted_out` vale só para este tenant e bloqueia os envios dele.
 * - `opted_in` não desfaz o opt-out do canal: só o próprio paciente (START/VOLTAR no
 *   WhatsApp) remove a supressão. Com supressão ativa, responde `recipient_opted_out`.
 */
export async function setContactConsent(
  input: {
    organizationId: string;
    tenantId: string;
    phoneE164: string;
    status: ConsentStatus;
    source: ConsentSource;
  },
  db: DbClient = getPrisma(),
  now: Date = new Date(),
): Promise<ContactView> {
  const tenant = await findTenant(db, input.organizationId, input.tenantId);
  const suppressed = await isSuppressed(db, tenant.organizationId, input.phoneE164);

  if (input.status === "opted_in" && suppressed) {
    throw new ContactError(
      "recipient_opted_out",
      "Recipient opted out on WhatsApp; only the recipient can opt back in",
    );
  }

  const source: OptInSource = input.source === "manual" ? "MANUAL" : "CONSUMER_ASSERTED";
  const data =
    input.status === "opted_in"
      ? { optInStatus: "OPTED_IN" as const, optInSource: source, optInAt: now }
      : { optInStatus: "OPTED_OUT" as const, optInSource: source, optOutAt: now };

  const contact = await db.contact.upsert({
    where: { tenantId_phoneE164: { tenantId: tenant.id, phoneE164: input.phoneE164 } },
    create: { tenantId: tenant.id, phoneE164: input.phoneE164, ...data },
    update: data,
    select: CONTACT_SELECT,
  });

  return toView(input.phoneE164, contact, suppressed);
}
