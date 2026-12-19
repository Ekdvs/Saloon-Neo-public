import { Registry, Counter, Gauge, Histogram, collectDefaultMetrics } from "prom-client";
import prisma from "@/lib/prisma";

type MetricsStore = {
  registry: Registry;
  httpRequests: Counter<"method" | "route" | "status_code">;
  httpDuration: Histogram<"method" | "route" | "status_code">;
  httpInFlight: Gauge;
  dbUp: Gauge;
  dbLatency: Gauge;
};

const globalForMetrics = globalThis as unknown as { __metrics?: MetricsStore };

const build = (): MetricsStore => {
  const registry = new Registry();
  registry.setDefaultLabels({ app: "salon-api" });

  // CPU, memory, event loop lag, GC, open handles ...
  collectDefaultMetrics({ register: registry, prefix: "salon_" });

  const httpRequests = new Counter({
    name: "salon_http_requests_total",
    help: "Total HTTP requests",
    labelNames: ["method", "route", "status_code"] as const,
    registers: [registry],
  });

  const httpDuration = new Histogram({
    name: "salon_http_request_duration_seconds",
    help: "HTTP request duration in seconds",
    labelNames: ["method", "route", "status_code"] as const,
    buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [registry],
  });

  const httpInFlight = new Gauge({
    name: "salon_http_requests_in_flight",
    help: "Requests currently being handled",
    registers: [registry],
  });

  // dbLatency must be declared BEFORE dbUp because dbUp's collect() uses it
  const dbLatency = new Gauge({
    name: "salon_db_check_duration_seconds",
    help: "Duration of the last database check",
    registers: [registry],
  });

  // FIX: previously nothing ever set this gauge, so it exported 0 (= "DOWN").
  // Now it pings the DB on every scrape.
  const dbUp = new Gauge({
    name: "salon_db_up",
    help: "1 if the last database check succeeded, else 0",
    registers: [registry],
    async collect() {
      const start = process.hrtime.bigint();
      try {
        await prisma.$queryRaw`SELECT 1`;
        this.set(1);
      } catch (error) {
        console.error("METRIC_COLLECT_ERROR salon_db_up:", error);
        this.set(0);
      }
      dbLatency.set(Number(process.hrtime.bigint() - start) / 1e9);
    },
  });

  // ── Business gauges: read from the DB on every scrape ──
  const grouped = <K extends string>(
    name: string,
    help: string,
    label: string,
    allValues: readonly K[],
    fetchRows: () => Promise<{ key: K; count: number }[]>,
  ) =>
    new Gauge({
      name,
      help,
      labelNames: [label],
      registers: [registry],
      async collect() {
        try {
          const rows = await fetchRows();
          this.reset();
          for (const value of allValues) this.set({ [label]: value }, 0); // keep zero series
          for (const r of rows) this.set({ [label]: r.key }, r.count);
        } catch (error) {
          console.error(`METRIC_COLLECT_ERROR ${name}:`, error);
        }
      },
    });

  grouped(
    "salon_orders",
    "Orders by delivery status",
    "status",
    ["PENDING", "SHIPPED", "DELIVERED", "CANCELLED"] as const,
    async () =>
      (await prisma.order.groupBy({ by: ["deliveryStatus"], _count: { _all: true } })).map((r) => ({
        key: r.deliveryStatus,
        count: r._count._all,
      })),
  );

  grouped(
    "salon_appointments",
    "Appointments by status",
    "status",
    ["PENDING", "CONFIRMED", "COMPLETED", "CANCELLED", "NO_SHOW"] as const,
    async () =>
      (await prisma.appointment.groupBy({ by: ["status"], _count: { _all: true } })).map((r) => ({
        key: r.status,
        count: r._count._all,
      })),
  );

  grouped(
    "salon_payments",
    "Customer payments by status",
    "status",
    ["PENDING", "COMPLETED", "FAILED", "REFUNDED", "REJECTED"] as const,
    async () =>
      (await prisma.payment.groupBy({ by: ["paymentStatus"], _count: { _all: true } })).map((r) => ({
        key: r.paymentStatus,
        count: r._count._all,
      })),
  );

  grouped(
    "salon_users",
    "Users by role",
    "role",
    ["CUSTOMER", "STAFF", "MANAGER", "ACCOUNTANT", "SALON_OWNER", "ADMIN"] as const,
    async () =>
      (await prisma.user.groupBy({ by: ["role"], _count: { _all: true } })).map((r) => ({
        key: r.role,
        count: r._count._all,
      })),
  );

  new Gauge({
    name: "salon_revenue_lkr",
    help: "Completed customer payments, by period",
    labelNames: ["period"],
    registers: [registry],
    async collect() {
      try {
        const now = new Date();
        const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        const sum = async (from?: Date) =>
          Number(
            (
              await prisma.payment.aggregate({
                where: { paymentStatus: "COMPLETED", ...(from && { createdAt: { gte: from } }) },
                _sum: { paidAmount: true },
              })
            )._sum.paidAmount ?? 0,
          );
        const [today, month, all] = await Promise.all([sum(startOfDay), sum(startOfMonth), sum()]);
        this.set({ period: "today" }, today);
        this.set({ period: "month" }, month);
        this.set({ period: "all" }, all);
      } catch (error) {
        console.error("METRIC_COLLECT_ERROR salon_revenue_lkr:", error);
      }
    },
  });

  return { registry, httpRequests, httpDuration, httpInFlight, dbUp, dbLatency };
};

export const metrics = (globalForMetrics.__metrics ??= build());
export const registry = metrics.registry;