
import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requireUser } from "@/lib/permissions";
import { invalidId, parseBody, toErrorResponse } from "@/lib/route-utils";
import * as cart from "@/services/cart.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

type Ctx = { params: Promise<{ productId: string }> };

// quantity 0 removes the line
export const PUT = withMetrics("/api/cart/[productId]", async (request: NextRequest, { params }: Ctx) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            const { productId } = await params;
            const bad = await invalidId(productId);
            if (bad) return bad;
            const body = await parseBody(request, v.cartUpdateSchema);
            if (!body.ok) return body.response;
            return successResponse("Cart updated", await cart.setQuantity(guard.user.id, productId, body.data.quantity));
          } catch (error) {
            return toErrorResponse(error, "PUT /api/cart/[productId]");
          }
        });

export const DELETE = withMetrics("/api/cart/[productId]", async (request: NextRequest, { params }: Ctx) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            const { productId } = await params;
            const bad = await invalidId(productId);
            if (bad) return bad;
            return successResponse("Item removed", await cart.setQuantity(guard.user.id, productId, 0));
          } catch (error) {
            return toErrorResponse(error, "DELETE /api/cart/[productId]");
          }
        });
