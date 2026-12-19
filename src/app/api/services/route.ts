import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { getCurrentUser } from "@/lib/auth";
import { isElevated, requirePrivilege } from "@/lib/permissions";
import { parseBody, parseQuery, toErrorResponse } from "@/lib/route-utils";
import * as catalog from "@/services/catalog.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

// Public: active services. Management roles can see inactive ones too.
export const GET = withMetrics("/api/services", async (request: NextRequest) => {
          try {
            const q = await parseQuery(request, v.serviceListQuery);
            if (!q.ok) return q.response;
            const user = (await getCurrentUser(request)).user;
            const result = await catalog.listServices(q.data, !!user && isElevated(user));
            return successResponse("Services fetched successfully", result);
          } catch (error) {
            return toErrorResponse(error, "GET /api/services");
          }
        });

export const POST = withMetrics("/api/services", async (request: NextRequest) => {
          try {
            const guard = await requirePrivilege(request, "service:create4444444444");
            console.log("guard", guard);
            if (!guard.ok) return guard.response;
            const body = await parseBody(request, v.createServiceSchema);
            if (!body.ok) return body.response;
            const service = await catalog.createService(body.data);
            return successResponse("Service created successfully", service, 201);
          } catch (error) {
            return toErrorResponse(error, "POST /api/services");
          }
        });
