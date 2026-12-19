import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { metrics } from "@/lib/metrics";
import { withMetrics } from "@/lib/with-metrics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DB_TIMEOUT_MS = 3000;

const checkDatabase = async () => {
  const start = performance.now();
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) => setTimeout(() => reject(new Error("DB timeout")), DB_TIMEOUT_MS)),
    ]);
    return { ok: true, ms: performance.now() - start };
  } catch (error) {
    console.error("HEALTH_CHECK_ERROR:", error);
    return { ok: false, ms: performance.now() - start };
  }
};

export const GET = withMetrics("/api/health", async () => {
          const start = Date.now();
          const db = await checkDatabase();

          metrics.dbUp.set(db.ok ? 1 : 0);
          metrics.dbLatency.set(db.ms / 1000);

          return NextResponse.json(
            {
              status: db.ok ? "healthy" : "unhealthy",
              timestamp: new Date().toISOString(),
              uptime: `${Math.round(process.uptime())}s`,
              services: {
                application: "healthy",
                database: db.ok ? "healthy" : "unhealthy",
              },
              databaseLatency: `${Math.round(db.ms)}ms`,
              responseTime: `${Date.now() - start}ms`,
            },
            {
              status: db.ok ? 200 : 503,
              headers: { "Cache-Control": "no-store" },
            },
          );
        });