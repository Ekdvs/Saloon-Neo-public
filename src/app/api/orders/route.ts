import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requireUser } from "@/lib/permissions";
import { parseBody, parseQuery, toErrorResponse } from "@/lib/route-utils";
import * as orders from "@/services/order.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

// Customers see their own orders; management sees all.
export const GET = withMetrics("/api/orders", async (request: NextRequest) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            const q = await parseQuery(request, v.orderListQuery);
            if (!q.ok) return q.response;
            return successResponse("Orders fetched successfully", await orders.listOrders(guard.user, q.data));
          } catch (error) {
            return toErrorResponse(error, "GET /api/orders");
          }
        });

// Checkout: converts the current cart into an order.
export const POST = withMetrics("/api/orders", async (request: NextRequest) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            const body = await parseBody(request, v.createOrderSchema);
            if (!body.ok) return body.response;
            return successResponse("Order placed successfully", await orders.checkout(guard.user.id, body.data), 201);
          } catch (error) {
            return toErrorResponse(error, "POST /api/orders");
          }
        });
