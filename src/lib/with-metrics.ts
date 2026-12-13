import type { NextRequest } from "next/server";
import { metrics } from "@/lib/metrics";

type Handler<C> = (request: NextRequest, ctx: C) => Promise<Response> | Response;

export const withMetrics =
  <C>(route: string, handler: Handler<C>): Handler<C> =>
  async (request, ctx) => {
    const stop = metrics.httpDuration.startTimer();
    metrics.httpInFlight.inc();
    let status = 500;
    try {
      const response = await handler(request, ctx);
      status = response.status;
      return response;
    } finally {
      const labels = { method: request.method, route, status_code: String(status) };
      stop(labels);
      metrics.httpRequests.inc(labels);
      metrics.httpInFlight.dec();
    }
  };