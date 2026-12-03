
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse } from "@/lib/api-response";
import { requireUser, type Guard } from "@/lib/permissions";
import { parseBody, parseQuery, toErrorResponse } from "@/lib/route-utils";
import type { RequestUser } from "@/lib/type/requestUser";

type Role =
  | "CUSTOMER"
  | "STAFF"
  | "MANAGER"
  | "ACCOUNTANT"
  | "SALON_OWNER"
  | "ADMIN";

interface RouteOptions<
  TBody extends z.ZodType | undefined = undefined,
  TQuery extends z.ZodType | undefined = undefined
> {
  auth?: boolean;
  roles?: Role[];
  body?: TBody;
  query?: TQuery;
  rateLimit?: number;
  rateKey?: string;
}

export function route<
  TBody extends z.ZodType | undefined = undefined,
  TQuery extends z.ZodType | undefined = undefined
>(
  options: RouteOptions<TBody, TQuery>,
  handler: (
    request: NextRequest,
    context: {
      user: RequestUser | null;
      body: TBody extends z.ZodType ? z.output<TBody> : undefined;
      query: TQuery extends z.ZodType ? z.output<TQuery> : undefined;
      params: Record<string, string>;
    }
  ) => Promise<NextResponse>
) {
  return async (
    request: NextRequest,
    context?: {
      params?: Promise<Record<string, string>>;
    }
  ): Promise<Response> => {
    try {
      // 1. Rate limit (stubbed for now)

      // 2. Authenticate
      let user: RequestUser | null = null;

      if (options.auth) {
        const guard: Guard = await requireUser(request);

        if (!guard.ok) return guard.response;

        user = guard.user;

        if (
          options.roles &&
          !options.roles.includes(user.role as Role)
        ) {
          return errorResponse("Forbidden", null, 403);
        }
      }

      // 3. Validate dynamic segments
      const params = (await context?.params) ?? {};

      for (const [key, value] of Object.entries(params)) {
        if (key === "id" || key.endsWith("Id")) {
          if (!z.uuid().safeParse(value).success) {
            return errorResponse(`Invalid ${key}`, null, 400);
          }
        }
      }

      // 4. Parse body
      let body: unknown = undefined;

      if (options.body) {
        const parsedBody = await parseBody(request, options.body);

        if (!parsedBody.ok) return parsedBody.response;

        body = parsedBody.data;
      }

      // 5. Parse query
      let query: unknown = undefined;

      if (options.query) {
        const parsedQuery = await parseQuery(request, options.query);

        if (!parsedQuery.ok) return parsedQuery.response;

        query = parsedQuery.data;
      }

      // 6. Call handler
      const response = await handler(request, {
        user,
        body: body as TBody extends z.ZodType ? z.output<TBody> : undefined,
        query: query as TQuery extends z.ZodType ? z.output<TQuery> : undefined,
        params,
      });

      response.headers.set("Cache-Control", "no-store");

      return response;
    } catch (error) {
      return toErrorResponse(error, "Unhandled route error");
    }
  };
}
