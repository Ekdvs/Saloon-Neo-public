import { NextRequest } from "next/server";
import { metrics } from "@/lib/metrics";

type Handler = (req: NextRequest, ctx: any) => Promise<Response> | Response;

/**
 * Wrap a route handler so every request is recorded in Prometheus.
 *
 * `route` must be a route TEMPLATE such as "/api/orders/[id]",
 * never the raw URL, or label cardinality will explode.
 *
 * Usage:
 *   export const GET = withMetrics("/api/orders", async (req) => {
 *     return NextResponse.json({ ok: true });
 *   });
 *
 * Do NOT wrap /api/metrics itself.
 */
export const withMetrics =
  (route: string, handler: Handler): Handler =>
  async (req, ctx) => {
    const endTimer = metrics.httpDuration.startTimer();
    metrics.httpInFlight.inc();
    let status = 500; // if the handler throws, count it as a 500

    try {
      const res = await handler(req, ctx);
      status = res.status;
      return res;
    } finally {
      const labels = {
        method: req.method,
        route,
        status_code: String(status),
      };
      metrics.httpRequests.inc(labels);
      endTimer(labels);
      metrics.httpInFlight.dec();
    }
  };