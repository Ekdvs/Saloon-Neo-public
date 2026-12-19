import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { getCurrentUser } from "@/lib/auth";
import { isElevated, requirePrivilege } from "@/lib/permissions";
import { invalidId, parseBody, toErrorResponse } from "@/lib/route-utils";
import * as staff from "@/services/staff.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

type Ctx = { params: Promise<{ id: string }> };

export const GET = withMetrics("/api/staff/[id]", async (request: NextRequest, { params }: Ctx) => {
          try {
            const { id } = await params;
            const bad = await invalidId(id);
            if (bad) return bad;
            const user = (await getCurrentUser(request)).user;
            return successResponse("Staff profile fetched", await staff.getStaffProfile(id, !!user && isElevated(user)));
          } catch (error) {
            return toErrorResponse(error, "GET /api/staff/[id]");
          }
        });

export const PATCH = withMetrics("/api/staff/[id]", async (request: NextRequest, { params }: Ctx) => {
          try {
            const guard = await requirePrivilege(request, "staff:manage");
            if (!guard.ok) return guard.response;
            const { id } = await params;
            const bad = await invalidId(id);
            if (bad) return bad;
            const body = await parseBody(request, v.updateStaffSchema);
            if (!body.ok) return body.response;
            return successResponse("Staff profile updated", await staff.updateStaffProfile(id, body.data));
          } catch (error) {
            return toErrorResponse(error, "PATCH /api/staff/[id]");
          }
        });
