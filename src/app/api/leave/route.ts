import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requireUser } from "@/lib/permissions";
import { parseBody, parseQuery, toErrorResponse } from "@/lib/route-utils";
import * as leave from "@/services/leave.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

export const GET = withMetrics("/api/leave", async (request: NextRequest) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            const q = await parseQuery(request, v.leaveListQuery);
            if (!q.ok) return q.response;
            return successResponse("Leave requests fetched", await leave.listLeave(guard.user, q.data));
          } catch (error) {
            return toErrorResponse(error, "GET /api/leave");
          }
        });

export const POST = withMetrics("/api/leave", async (request: NextRequest) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            const body = await parseBody(request, v.leaveRequestSchema);
            if (!body.ok) return body.response;
            return successResponse("Leave requested", await leave.requestLeave(guard.user, body.data), 201);
          } catch (error) {
            return toErrorResponse(error, "POST /api/leave");
          }
        });
