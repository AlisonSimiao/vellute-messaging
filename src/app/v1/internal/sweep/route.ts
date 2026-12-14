import { timingSafeEqual } from "node:crypto";
import { sweepMessages } from "@/core/application/messages/messages";
import { logger } from "@/core/infrastructure/logging/logger";
import { problem } from "@/core/shared/http/problem";

function isAuthorized(request: Request): boolean {
  const secret = process.env.SWEEP_SECRET;
  if (!secret) return false;

  const header = request.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) return false;

  const provided = Buffer.from(header.slice("Bearer ".length), "utf8");
  const expected = Buffer.from(secret, "utf8");
  if (provided.length !== expected.length) return false;

  return timingSafeEqual(provided, expected);
}

async function run(request: Request): Promise<Response> {
  if (!process.env.SWEEP_SECRET) {
    logger.error("sweep authentication is not configured");
    return problem(503, "service_unavailable", "Service is not configured");
  }

  if (!isAuthorized(request)) {
    return problem(401, "unauthorized", "Authentication failed");
  }

  try {
    const result = await sweepMessages();
    return Response.json(result);
  } catch (error) {
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "message sweep failed",
    );
    return problem(503, "service_unavailable", "Service is unavailable");
  }
}

/** Vercel Cron chama com GET; Netlify Scheduled Function pode usar POST. */
export async function GET(request: Request): Promise<Response> {
  return run(request);
}

export async function POST(request: Request): Promise<Response> {
  return run(request);
}
