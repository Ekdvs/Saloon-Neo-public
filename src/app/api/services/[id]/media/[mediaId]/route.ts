import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requirePrivilege } from "@/lib/permissions";
import { invalidId, toErrorResponse } from "@/lib/route-utils";
import * as catalog from "@/services/catalog.service";
import { withMetrics } from "@/lib/with-metrics";

type Ctx = { params: Promise<{ id: string; mediaId: string }> };

export const DELETE = withMetrics("/api/services/[id]/media/[mediaId]", async (request: NextRequest, { params }: Ctx) => {
          try {
            const guard = await requirePrivilege(request, "service:update");
            if (!guard.ok) return guard.response;
            const { id, mediaId } = await params;
            const bad = (await invalidId(id)) ?? (await invalidId(mediaId));
            if (bad) return bad;
            return successResponse("Media deleted", await catalog.deleteServiceMedia(id, mediaId));
          } catch (error) {
            return toErrorResponse(error, "DELETE /api/services/[id]/media/[mediaId]");
          }
        });