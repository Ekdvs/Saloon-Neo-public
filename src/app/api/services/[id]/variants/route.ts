import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requirePrivilege } from "@/lib/permissions";
import { invalidId, parseBody, toErrorResponse } from "@/lib/route-utils";
import * as catalog from "@/services/catalog.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

export const POST = withMetrics("/api/services/[id]/variants", async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
          try {
            const guard = await requirePrivilege(request, "service:update");
            if (!guard.ok) return guard.response;
            const { id } = await params;
            const bad = await invalidId(id);
            if (bad) return bad;
            const body = await parseBody(request, v.createVariantSchema);
            if (!body.ok) return body.response;
            return successResponse("Variant created successfully", await catalog.createVariant(id, body.data), 201);
          } catch (error) {
            console.log(error);
            return toErrorResponse(error, "POST /api/services/[id]/variants");
          }
        });
