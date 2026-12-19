import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requirePrivilege, requireUser } from "@/lib/permissions";
import { invalidId, parseBody, toErrorResponse } from "@/lib/route-utils";
import * as orders from "@/services/order.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

type Ctx = { params: Promise<{ id: string }> };

export const GET = withMetrics("/api/orders/[id]", async (request: NextRequest, { params }: Ctx) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;

            const { id } = await params;

            const bad = await invalidId(id);
            if (bad) return bad;

            const order = await orders.getOrder(guard.user, id);

            return successResponse("Order fetched successfully", order);
          } catch (error) {
            return toErrorResponse(error, "GET /api/orders/[id]");
          }
        });

export const PATCH = withMetrics("/api/orders/[id]", async (request: NextRequest, { params }: Ctx) => {
          try {
            const guard = await requirePrivilege(request, "order:manage");
            if (!guard.ok) return guard.response;
            const { id } = await params;
            const bad = await invalidId(id);
            if (bad) return bad;
            const body = await parseBody(request, v.orderStatusSchema);
            if (!body.ok) return body.response;
            return successResponse("Order status updated", await orders.updateDeliveryStatus(id, body.data.deliveryStatus));
          } catch (error) {
            return toErrorResponse(error, "PATCH /api/orders/[id]");
          }
        });
