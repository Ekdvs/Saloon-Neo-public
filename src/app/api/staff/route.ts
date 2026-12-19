import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { getCurrentUser } from "@/lib/auth";
import { isElevated, requirePrivilege } from "@/lib/permissions";
import { parseBody, parseQuery, toErrorResponse } from "@/lib/route-utils";
import * as staff from "@/services/staff.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

// Public: bookable staff with no pay or ID data. Management sees full records.
export const GET = withMetrics("/api/staff", async (request: NextRequest) => {
          try {
            const q = await parseQuery(request, v.staffListQuery);
            if (!q.ok) return q.response;
            const user = (await getCurrentUser(request)).user;
            const full = !!user && isElevated(user);
            return successResponse("Staff fetched successfully", await staff.listStaff(q.data, full));
          } catch (error) {
            return toErrorResponse(error, "GET /api/staff");
          }
        });

export const POST = withMetrics("/api/staff", async (request: NextRequest) => {
          try {
            const guard = await requirePrivilege(request, "staff:manage");
            if (!guard.ok) return guard.response;
            const body = await parseBody(request, v.createStaffSchema);
            if (!body.ok) return body.response;
            return successResponse("Staff profile created", await staff.createStaffProfile(body.data), 201);
          } catch (error) {
            return toErrorResponse(error, "POST /api/staff");
          }
        });
