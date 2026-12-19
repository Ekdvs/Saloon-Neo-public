import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requireUser } from "@/lib/permissions";
import { invalidId, parseBody, toErrorResponse } from "@/lib/route-utils";
import * as appts from "@/services/appointment.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

type Ctx = { params: Promise<{ id: string }> };

export const GET = withMetrics("/api/appointments/[id]", async (request: NextRequest, { params }: Ctx) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            const { id } = await params;
            const bad = await invalidId(id);
            if (bad) return bad;
            return successResponse("Appointment fetched successfully", await appts.getAppointment(guard.user, id));
          } catch (error) {
            return toErrorResponse(error, "GET /api/appointments/[id]");
          }
        });

// Customers cancel; staff confirm, complete, or mark no-show.
export const PATCH = withMetrics("/api/appointments/[id]", async (request: NextRequest, { params }: Ctx) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            const { id } = await params;
            const bad = await invalidId(id);
            if (bad) return bad;
            const body = await parseBody(request, v.appointmentStatusSchema);
            if (!body.ok) return body.response;
            return successResponse("Appointment updated", await appts.updateAppointmentStatus(guard.user, id, body.data.status));
          } catch (error) {
            return toErrorResponse(error, "PATCH /api/appointments/[id]");
          }
        });
