import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requirePrivilege } from "@/lib/permissions";
import { invalidId, parseBody, toErrorResponse } from "@/lib/route-utils";
import * as catalog from "@/services/catalog.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

type Ctx = { params: Promise<{ id: string; variantId: string }> };

export const PUT = withMetrics("/api/services/[id]/variants/[variantId]", async (request: NextRequest, { params }: Ctx) => {
          try {
            const guard = await requirePrivilege(request, "service:update");
            if (!guard.ok) return guard.response;
            const { id, variantId } = await params;
            const bad = (await invalidId(id)) ?? (await invalidId(variantId));
            if (bad) return bad;
            const body = await parseBody(request, v.updateVariantSchema);
            if (!body.ok) return body.response;
            return successResponse("Variant updated successfully", await catalog.updateVariant(id, variantId, body.data));
          } catch (error) {
            console.error(error);
            return toErrorResponse(error, "PUT variant");
          }
        });

export const DELETE = withMetrics("/api/services/[id]/variants/[variantId]", async (request: NextRequest, { params }: Ctx) => {
          try {
            const guard = await requirePrivilege(request, "service:delete");
            if (!guard.ok) return guard.response;
            const { id, variantId } = await params;
            const bad = (await invalidId(id)) ?? (await invalidId(variantId));
            if (bad) return bad;
            return successResponse("Variant discontinued", await catalog.discontinueVariant(id, variantId));
          } catch (error) {
            return toErrorResponse(error, "DELETE variant");
          }
        });
