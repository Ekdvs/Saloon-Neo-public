import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requireUser } from "@/lib/permissions";
import { parseQuery, toErrorResponse } from "@/lib/route-utils";
import * as attendance from "@/services/attendance.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

export const GET = withMetrics("/api/attendance", async (request: NextRequest) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            const q = await parseQuery(request, v.attendanceListQuery);
            if (!q.ok) return q.response;
            return successResponse("Attendance fetched", await attendance.listAttendance(guard.user, q.data));
          } catch (error) {
            return toErrorResponse(error, "GET /api/attendance");
          }
        });
