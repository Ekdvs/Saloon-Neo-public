import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requireUser } from "@/lib/permissions";
import { invalidId, parseBody, toErrorResponse } from "@/lib/route-utils";
import * as leave from "@/services/leave.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

// Managers approve/reject; the requester (or a manager) may cancel.
export const PATCH = withMetrics("/api/leave/[id]", async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            const { id } = await params;
            const bad = await invalidId(id);
            if (bad) return bad;
            const body = await parseBody(request, v.leaveDecisionSchema);
            if (!body.ok) return body.response;
            return successResponse("Leave updated", await leave.decideLeave(guard.user, id, body.data.status));
          } catch (error) {
            return toErrorResponse(error, "PATCH /api/leave/[id]");
          }
        });
