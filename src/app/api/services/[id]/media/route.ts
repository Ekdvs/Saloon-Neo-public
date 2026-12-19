import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requirePrivilege } from "@/lib/permissions";
import { invalidId, parseBody, toErrorResponse } from "@/lib/route-utils";
import * as catalog from "@/services/catalog.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

type Ctx = { params: Promise<{ id: string }> };

// Confirm uploaded files and attach them to the service (or a variant).
export const POST = withMetrics("/api/services/[id]/media", async (request: NextRequest, { params }: Ctx) => {
          try {
            const guard = await requirePrivilege(request, "service:update");
            if (!guard.ok) return guard.response;
            const { id } = await params;
            const bad = await invalidId(id);
            if (bad) return bad;
            const body = await parseBody(request, v.serviceMediaAttachSchema);
            if (!body.ok) return body.response;
            return successResponse("Media added successfully", await catalog.attachServiceMedia(id, body.data), 201);
          } catch (error) {
            return toErrorResponse(error, "POST /api/services/[id]/media");
          }
        });

// Reorder media.
export const PUT = withMetrics("/api/services/[id]/media", async (request: NextRequest, { params }: Ctx) => {
          try {
            const guard = await requirePrivilege(request, "service:update");
            if (!guard.ok) return guard.response;
            const { id } = await params;
            const bad = await invalidId(id);
            if (bad) return bad;
            const body = await parseBody(request, v.serviceMediaReorderSchema);
            if (!body.ok) return body.response;
            return successResponse("Media reordered", await catalog.reorderServiceMedia(id, body.data));
          } catch (error) {
            return toErrorResponse(error, "PUT /api/services/[id]/media");
          }
        });