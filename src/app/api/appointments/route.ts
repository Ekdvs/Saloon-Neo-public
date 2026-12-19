import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requireUser } from "@/lib/permissions";
import { parseBody, parseQuery, toErrorResponse } from "@/lib/route-utils";
import * as appts from "@/services/appointment.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

export const GET = withMetrics("/api/appointments", async (request: NextRequest) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            const q = await parseQuery(request, v.appointmentListQuery);
            if (!q.ok) return q.response;
            return successResponse("Appointments fetched successfully", await appts.listAppointments(guard.user, q.data));
          } catch (error) {
            return toErrorResponse(error, "GET /api/appointments");
          }
        });

export const POST = withMetrics("/api/appointments", async (request: NextRequest) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            const body = await parseBody(request, v.createAppointmentSchema);
            if (!body.ok) return body.response;
            return successResponse("Appointment booked successfully", await appts.createAppointment(guard.user, body.data), 201);
          } catch (error) {
            return toErrorResponse(error, "POST /api/appointments");
          }
        });
