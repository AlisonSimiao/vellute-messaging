import { describe, expect, it, vi } from "vitest";

vi.mock("@/core/infrastructure/db/prisma", () => ({
  getPrisma: () => ({
    $queryRaw: vi.fn().mockResolvedValue([{ "?column?": 1 }]),
  }),
}));

vi.mock("@/core/infrastructure/logging/logger", () => ({
  logger: { error: vi.fn() },
}));

import { GET } from "./route";

describe("GET /v1/health", () => {
  it("returns 200 when the database is available", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "ok",
      database: "ok",
    });
  });
});
