import { NextRequest } from "next/server";
import { successResponse } from "@/lib/api-response";
import { getCurrentUser } from "@/lib/auth";
import { requireUser } from "@/lib/permissions";
import { parseBody, parseQuery, toErrorResponse } from "@/lib/route-utils";
import * as reviews from "@/services/review.service";
import * as v from "@/lib/validations/salon.validation";
import { withMetrics } from "@/lib/with-metrics";

// Public: approved reviews. Managers can filter by any status.
export const GET = withMetrics("/api/reviews", async (request: NextRequest) => {
          try {
            const q = await parseQuery(request, v.reviewListQuery);
            if (!q.ok) return q.response;
            const user = (await getCurrentUser(request)).user;
            return successResponse("Reviews fetched successfully", await reviews.listReviews(user, q.data));
          } catch (error) {
            return toErrorResponse(error, "GET /api/reviews");
          }
        });

export const POST = withMetrics("/api/reviews", async (request: NextRequest) => {
          try {
            const guard = await requireUser(request);
            if (!guard.ok) return guard.response;
            const body = await parseBody(request, v.createReviewSchema);
            if (!body.ok) return body.response;
            return successResponse("Review submitted for approval", await reviews.createReview(guard.user, body.data), 201);
          } catch (error) {
            return toErrorResponse(error, "POST /api/reviews");
          }
        });
