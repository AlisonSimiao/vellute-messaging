import { NextResponse } from "next/server";
import { getPrisma } from "@/core/infrastructure/db/prisma";
import { logger } from "@/core/infrastructure/logging/logger";

export async function GET() {
  let database: "ok" | "unavailable" = "ok";

  try {
    await getPrisma().$queryRaw`SELECT 1`;
  } catch (error) {
    database = "unavailable";
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "database health check failed",
    );
  }

  const body = {
    status: database === "ok" ? "ok" : "degraded",
    version: process.env.npm_package_version ?? "0.1.0",
    database,
    timestamp: new Date().toISOString(),
  };

  return NextResponse.json(body, {
    status: database === "ok" ? 200 : 503,
  });
}
