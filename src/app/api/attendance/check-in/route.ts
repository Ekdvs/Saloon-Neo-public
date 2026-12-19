import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requireUser } from "@/lib/permissions";
import { toErrorResponse } from "@/lib/route-utils";
import * as attendance from "@/services/attendance.service";
import { withMetrics } from "@/lib/with-metrics";

export const POST = withMetrics("/api/attendance/check-in", async (request: NextRequest) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            return successResponse("Checked in", await attendance.checkIn(guard.user), 201);
          } catch (error) {
            return toErrorResponse(error, "POST /api/attendance/check-in");
          }
        });
