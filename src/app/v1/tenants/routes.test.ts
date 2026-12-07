import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
}));

vi.mock("@/core/application/security/auth", () => ({
  authorizeOrganization: vi.fn().mockResolvedValue({
    organizationId: "11111111-1111-4111-8111-111111111111",
  }),
}));

vi.mock("@/core/application/rate-limit/rate-limit", () => ({
  enforceOrganizationRateLimit: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/core/infrastructure/db/prisma", () => ({
  getPrisma: () => ({
    tenant: {
      findMany: mocks.findMany,
      findFirst: mocks.findFirst,
    },
  }),
}));

vi.mock("@/core/infrastructure/logging/logger", () => ({
  logger: { error: vi.fn() },
}));

import { GET as getTenant } from "./[tenantId]/route";
import { GET as listTenants } from "./route";

const organizationId = "11111111-1111-4111-8111-111111111111";

afterEach(() => {
  vi.clearAllMocks();
});

describe("tenant routes", () => {
  it("scopes tenant listing to the authenticated organization", async () => {
    mocks.findMany.mockResolvedValue([]);

    const response = await listTenants(
      new Request("https://messaging.test/v1/tenants?limit=20"),
    );

    expect(response.status).toBe(200);
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId },
        take: 21,
      }),
    );
  });

  it("does not reveal a tenant outside the authenticated organization", async () => {
    const tenantId = "22222222-2222-4222-8222-222222222222";
    mocks.findFirst.mockResolvedValue(null);

    const response = await getTenant(
      new Request(`https://messaging.test/v1/tenants/${tenantId}`),
      { params: Promise.resolve({ tenantId }) },
    );

    expect(response.status).toBe(404);
    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { id: tenantId, organizationId },
    });
  });
});
