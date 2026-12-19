import { NextRequest } from "next/server";
import { errorResponse, successResponse } from "@/lib/api-response";
import { getCurrentUser } from "@/lib/auth";
import { isElevated, requirePrivilege } from "@/lib/permissions";
import { invalidId, parseBody, toErrorResponse } from "@/lib/route-utils";
import * as catalog from "@/services/catalog.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

type Ctx = { params: Promise<{ id: string }> };

export const GET = withMetrics("/api/services/[id]", async (request: NextRequest, { params }: Ctx) => {
          try {
            const { id } = await params;
            const bad = await invalidId(id);
            if (bad) return bad;
            const user = (await getCurrentUser(request)).user;
            const service = await catalog.getService(id, !!user && isElevated(user));
            return successResponse("Service fetched successfully", service);
          } catch (error) {
            return toErrorResponse(error, "GET /api/services/[id]");
          }
        });

export const PUT = withMetrics("/api/services/[id]", async (request: NextRequest, { params }: Ctx) => {
          try {
            const guard = await requirePrivilege(request, "service:update");
            if (!guard.ok) return guard.response;
            const { id } = await params;
            const bad = await invalidId(id);
            if (bad) return bad;
            const body = await parseBody(request, v.updateServiceSchema);
            if (!body.ok) return body.response;
            return successResponse("Service updated successfully", await catalog.updateService(id, body.data));
          } catch (error) {
            return toErrorResponse(error, "PUT /api/services/[id]");
          }
        });

// Soft delete: marks DISCONTINUED so past appointments keep their history.
export const DELETE = withMetrics("/api/services/[id]", async (request: NextRequest, { params }: Ctx) => {
          try {
            const guard = await requirePrivilege(request, "service:delete");
            if (!guard.ok) return guard.response;
            const { id } = await params;
            const bad = await invalidId(id);
            if (bad) return bad;
            return successResponse("Service discontinued", await catalog.discontinueService(id));
          } catch (error) {
            return toErrorResponse(error, "DELETE /api/services/[id]");
          }
        });
