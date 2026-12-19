import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requireUser } from "@/lib/permissions";
import { parseBody, toErrorResponse } from "@/lib/route-utils";
import * as cart from "@/services/cart.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

export const GET = withMetrics("/api/cart", async (request: NextRequest) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            return successResponse("Cart fetched successfully", await cart.getCart(guard.user.id));
          } catch (error) {
            return toErrorResponse(error, "GET /api/cart");
          }
        });

export const POST = withMetrics("/api/cart", async (request: NextRequest) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            const body = await parseBody(request, v.cartAddSchema);
            if (!body.ok) return body.response;
            return successResponse("Item added to cart", await cart.addItem(guard.user.id, body.data.productId, body.data.quantity), 201);
          } catch (error) {
            return toErrorResponse(error, "POST /api/cart");
          }
        });

export const DELETE = withMetrics("/api/cart", async (request: NextRequest) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            return successResponse("Cart cleared", await cart.clearCart(guard.user.id));
          } catch (error) {
            return toErrorResponse(error, "DELETE /api/cart");
          }
        });
