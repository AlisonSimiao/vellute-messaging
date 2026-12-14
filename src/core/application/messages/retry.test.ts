import { afterEach, describe, expect, it, vi } from "vitest";
import {
  messageRetryPolicy,
  nextAttemptAfter,
  retryDelaySeconds,
  shouldRetry,
} from "./retry";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("message retry policy", () => {
  it("uses conservative defaults", () => {
    expect(messageRetryPolicy()).toEqual({
      maxAttempts: 5,
      baseDelaySeconds: 30,
      maxDelaySeconds: 900,
    });
  });

  it("reads overrides and ignores invalid values", () => {
    vi.stubEnv("MESSAGE_MAX_ATTEMPTS", "3");
    vi.stubEnv("MESSAGE_RETRY_BASE_SECONDS", "10");
    vi.stubEnv("MESSAGE_RETRY_MAX_SECONDS", "60");

    expect(messageRetryPolicy()).toEqual({
      maxAttempts: 3,
      baseDelaySeconds: 10,
      maxDelaySeconds: 60,
    });

    vi.stubEnv("MESSAGE_MAX_ATTEMPTS", "zero");
    expect(messageRetryPolicy().maxAttempts).toBe(5);
  });

  it("doubles the delay per attempt and respects the ceiling", () => {
    const policy = { maxAttempts: 6, baseDelaySeconds: 30, maxDelaySeconds: 300 };

    expect(retryDelaySeconds(1, policy)).toBe(30);
    expect(retryDelaySeconds(2, policy)).toBe(60);
    expect(retryDelaySeconds(3, policy)).toBe(120);
    expect(retryDelaySeconds(4, policy)).toBe(240);
    expect(retryDelaySeconds(5, policy)).toBe(300);
    expect(retryDelaySeconds(10, policy)).toBe(300);
  });

  it("places the next attempt relative to now", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    const next = nextAttemptAfter(2, {
      maxAttempts: 5,
      baseDelaySeconds: 30,
      maxDelaySeconds: 900,
    }, now);

    expect(next.toISOString()).toBe("2026-12-14T12:01:00.000Z");
  });

  it("retries only transient failures within the attempt budget", () => {
    const policy = { maxAttempts: 3, baseDelaySeconds: 30, maxDelaySeconds: 900 };

    expect(shouldRetry(true, 1, policy)).toBe(true);
    expect(shouldRetry(true, 2, policy)).toBe(true);
    expect(shouldRetry(true, 3, policy)).toBe(false);
    expect(shouldRetry(false, 1, policy)).toBe(false);
  });
});
