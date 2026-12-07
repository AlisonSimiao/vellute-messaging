import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
}));

vi.mock("@/core/infrastructure/db/prisma", () => ({
  getPrisma: () => ({ $queryRaw: mocks.queryRaw }),
}));

vi.mock("@/core/infrastructure/logging/logger", () => ({
  logger: { error: vi.fn() },
}));

import {
  enforceOrganizationRateLimit,
  enforcePlatformRateLimit,
  evaluateRateLimit,
} from "./rate-limit";

afterEach(() => {
  vi.clearAllMocks();
  delete process.env.RATE_LIMIT_ORGANIZATION_PER_MINUTE;
  delete process.env.RATE_LIMIT_TENANT_PER_MINUTE;
  delete process.env.RATE_LIMIT_PLATFORM_PER_MINUTE;
});

describe("evaluateRateLimit", () => {
  const now = 1_000_000;
  const resetAt = 1_060_000;

  it("allows a request at the limit", () => {
    const result = evaluateRateLimit(10, 10, now, resetAt);

    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(0);
  });

  it("blocks a request above the limit and reports the retry window", () => {
    const result = evaluateRateLimit(11, 10, now, resetAt);

    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
    expect(result.retryAfterSeconds).toBe(60);
  });
});

describe("enforceOrganizationRateLimit", () => {
  it("returns null while the organization is under the limit", async () => {
    mocks.queryRaw.mockResolvedValue([{ count: 1 }]);

    const response = await enforceOrganizationRateLimit(
      "11111111-1111-4111-8111-111111111111",
    );

    expect(response).toBeNull();
  });

  it("returns 429 with rate limit headers when the limit is exceeded", async () => {
    process.env.RATE_LIMIT_ORGANIZATION_PER_MINUTE = "1";
    mocks.queryRaw.mockResolvedValue([{ count: 2 }]);

    const response = await enforceOrganizationRateLimit(
      "11111111-1111-4111-8111-111111111111",
    );

    expect(response?.status).toBe(429);
    expect(response?.headers.get("retry-after")).toBeTruthy();
    expect(response?.headers.get("ratelimit-limit")).toBe("1");
    expect(await response?.json()).toMatchObject({ code: "rate_limited" });
  });

  it("consumes a second counter keyed by tenant when tenantId is provided", async () => {
    mocks.queryRaw.mockResolvedValue([{ count: 1 }]);

    await enforceOrganizationRateLimit(
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
    );

    expect(mocks.queryRaw).toHaveBeenCalledTimes(2);
  });

  it("fails open when the counter store is unavailable", async () => {
    mocks.queryRaw.mockRejectedValue(new Error("connection refused"));

    const response = await enforceOrganizationRateLimit(
      "11111111-1111-4111-8111-111111111111",
    );

    expect(response).toBeNull();
  });
});

describe("enforcePlatformRateLimit", () => {
  it("uses a single platform-scoped counter", async () => {
    mocks.queryRaw.mockResolvedValue([{ count: 1 }]);

    const response = await enforcePlatformRateLimit();

    expect(response).toBeNull();
    expect(mocks.queryRaw).toHaveBeenCalledTimes(1);
  });
});
