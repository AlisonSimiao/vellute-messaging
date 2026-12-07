import { Prisma } from "@prisma/client";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { logger } from "@/core/infrastructure/logging/logger";
import { problem } from "@/core/shared/http/problem";

export const RATE_LIMIT_WINDOW_SECONDS = 60;

export interface RateLimitRule {
  key: string;
  limit: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: Date;
}

function readPositiveInteger(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;

  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function organizationRateLimit(): number {
  return readPositiveInteger("RATE_LIMIT_ORGANIZATION_PER_MINUTE", 120);
}

export function tenantRateLimit(): number {
  return readPositiveInteger("RATE_LIMIT_TENANT_PER_MINUTE", 60);
}

export function platformRateLimit(): number {
  return readPositiveInteger("RATE_LIMIT_PLATFORM_PER_MINUTE", 60);
}

export function evaluateRateLimit(
  count: number,
  limit: number,
  nowMilliseconds: number,
  resetAtMilliseconds: number,
): RateLimitResult {
  const allowed = count <= limit;

  return {
    allowed,
    limit,
    remaining: Math.max(0, limit - count),
    retryAfterSeconds: allowed
      ? 0
      : Math.max(1, Math.ceil((resetAtMilliseconds - nowMilliseconds) / 1000)),
    resetAt: new Date(resetAtMilliseconds),
  };
}

export async function consumeRateLimit(
  rule: RateLimitRule,
  windowSeconds = RATE_LIMIT_WINDOW_SECONDS,
): Promise<RateLimitResult> {
  const nowMilliseconds = Date.now();
  const windowMilliseconds = windowSeconds * 1000;
  const windowStartMilliseconds =
    Math.floor(nowMilliseconds / windowMilliseconds) * windowMilliseconds;
  const windowStart = new Date(windowStartMilliseconds);
  const resetAt = new Date(windowStartMilliseconds + windowMilliseconds);

  try {
    const rows = await getPrisma().$queryRaw<Array<{ count: number }>>(
      Prisma.sql`
        INSERT INTO "rate_limit_counters" ("key", "windowStart", "count", "expiresAt")
        VALUES (${rule.key}, ${windowStart}, 1, ${resetAt})
        ON CONFLICT ("key", "windowStart")
        DO UPDATE SET "count" = "rate_limit_counters"."count" + 1
        RETURNING "count"
      `,
    );

    const count = Number(rows[0]?.count ?? 1);
    return evaluateRateLimit(count, rule.limit, nowMilliseconds, resetAt.getTime());
  } catch (error) {
    // A rate limiter must not take the API down when its storage fails.
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "rate limit counter failed",
    );

    return {
      allowed: true,
      limit: rule.limit,
      remaining: rule.limit,
      retryAfterSeconds: 0,
      resetAt,
    };
  }
}

function rateLimited(result: RateLimitResult): Response {
  return problem(429, "rate_limited", "Rate limit exceeded", {
    "Retry-After": String(result.retryAfterSeconds),
    "RateLimit-Limit": String(result.limit),
    "RateLimit-Remaining": String(result.remaining),
    "RateLimit-Reset": String(result.retryAfterSeconds),
  });
}

export async function enforceRateLimit(
  rules: RateLimitRule[],
  windowSeconds = RATE_LIMIT_WINDOW_SECONDS,
): Promise<Response | null> {
  for (const rule of rules) {
    const result = await consumeRateLimit(rule, windowSeconds);
    if (!result.allowed) return rateLimited(result);
  }

  return null;
}

export async function enforceOrganizationRateLimit(
  organizationId: string,
  tenantId?: string,
): Promise<Response | null> {
  const rules: RateLimitRule[] = [
    { key: `organization:${organizationId}`, limit: organizationRateLimit() },
  ];

  if (tenantId) {
    rules.push({
      key: `tenant:${organizationId}:${tenantId}`,
      limit: tenantRateLimit(),
    });
  }

  return enforceRateLimit(rules);
}

export async function enforcePlatformRateLimit(): Promise<Response | null> {
  return enforceRateLimit([
    { key: "platform", limit: platformRateLimit() },
  ]);
}
