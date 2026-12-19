import { NextRequest } from "next/server";
import { z } from "zod";
import { successResponse } from "@/lib/api-response";
import { requirePrivilege } from "@/lib/permissions";
import { invalidId, parseBody, toErrorResponse } from "@/lib/route-utils";
import * as attendance from "@/services/attendance.service";
import { withMetrics } from "@/lib/with-metrics";

const correctionSchema = z.object({
  status: z.enum(["PRESENT", "LATE", "HALF_DAY", "ABSENT", "ON_LEAVE", "HOLIDAY", "DAY_OFF"]).optional(),
  note: z.string().trim().max(500).nullish().transform((v) => v || null),
});

// Manager correction of a day's record.
export const PATCH = withMetrics("/api/attendance/[id]", async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
          try {
            const guard = await requirePrivilege(request, "attendance:manage");
            if (!guard.ok) return guard.response;
            const { id } = await params;
            const bad = await invalidId(id);
            if (bad) return bad;
            const body = await parseBody(request, correctionSchema);
            if (!body.ok) return body.response;
            return successResponse("Attendance corrected", await attendance.correctAttendance(guard.user, id, body.data));
          } catch (error) {
            return toErrorResponse(error, "PATCH /api/attendance/[id]");
          }
        });
