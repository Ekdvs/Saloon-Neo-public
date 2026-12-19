import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { requireUser } from "@/lib/permissions";
import { invalidId, parseBody, toErrorResponse } from "@/lib/route-utils";
import * as reviews from "@/services/review.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

// Managers moderate; the reviewed staff member may reply.
export const PATCH = withMetrics("/api/reviews/[id]", async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            const { id } = await params;
            const bad = await invalidId(id);
            if (bad) return bad;
            const body = await parseBody(request, v.moderateReviewSchema);
            if (!body.ok) return body.response;
            return successResponse("Review updated", await reviews.moderateReview(guard.user, id, body.data));
          } catch (error) {
            return toErrorResponse(error, "PATCH /api/reviews/[id]");
          }
        });
