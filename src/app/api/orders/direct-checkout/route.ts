import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requireUser } from "@/lib/permissions";
import { parseBody, toErrorResponse } from "@/lib/route-utils";
import * as orders from "@/services/order.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

// Direct checkout: purchases a product without using the cart.
export const POST = withMetrics("/api/orders/direct-checkout", async (request: NextRequest) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;

            const body = await parseBody(request, v.directCheckoutSchema);
            if (!body.ok) return body.response;

            return successResponse(
              "Order placed successfully",
              await orders.directCheckout(guard.user.id, body.data),
              201,
            );
          } catch (error) {
            console.error(error);
            return toErrorResponse(error, "POST /api/orders/direct-checkout");
          }
        });