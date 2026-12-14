import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sweepMessages: vi.fn(),
}));

vi.mock("@/core/application/messages/messages", () => ({
  sweepMessages: mocks.sweepMessages,
}));

vi.mock("@/core/infrastructure/logging/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { GET, POST } from "./route";

const secret = "sweep-secret-for-tests";

function requestWith(authorization?: string) {
  return new Request("https://messaging.test/v1/internal/sweep", {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("message sweep route", () => {
  it("rejects requests without the sweep secret configured", async () => {
    vi.stubEnv("SWEEP_SECRET", "");

    const response = await POST(requestWith(`Bearer ${secret}`));

    expect(response.status).toBe(503);
    expect(mocks.sweepMessages).not.toHaveBeenCalled();
  });

  it("rejects missing or wrong credentials", async () => {
    vi.stubEnv("SWEEP_SECRET", secret);

    expect((await POST(requestWith())).status).toBe(401);
    expect((await POST(requestWith("Bearer wrong"))).status).toBe(401);
    expect(mocks.sweepMessages).not.toHaveBeenCalled();
  });

  it("runs the sweep with a valid bearer token on GET and POST", async () => {
    vi.stubEnv("SWEEP_SECRET", secret);
    mocks.sweepMessages.mockResolvedValue({ reclaimed: 1, dispatched: 2 });

    const post = await POST(requestWith(`Bearer ${secret}`));
    expect(post.status).toBe(200);
    await expect(post.json()).resolves.toEqual({ reclaimed: 1, dispatched: 2 });

    const get = await GET(requestWith(`Bearer ${secret}`));
    expect(get.status).toBe(200);
    expect(mocks.sweepMessages).toHaveBeenCalledTimes(2);
  });

  it("returns 503 when the sweep throws", async () => {
    vi.stubEnv("SWEEP_SECRET", secret);
    mocks.sweepMessages.mockRejectedValue(new Error("db down"));

    const response = await POST(requestWith(`Bearer ${secret}`));

    expect(response.status).toBe(503);
  });
});
