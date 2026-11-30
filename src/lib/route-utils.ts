import { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse } from "@/lib/api-response";
import { ServiceError } from "@/lib/service-error";

export type Parsed<T> =
  | { ok: true; data: T; response: null }
  | { ok: false; data: null; response: NextResponse };

export const parseBody = async <S extends z.ZodType>(
  request: NextRequest,
  schema: S,
): Promise<Parsed<z.output<S>>> => {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return { ok: false, data: null, response: errorResponse("Invalid JSON body", null, 400) };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      data: null,
      response: errorResponse("Validation failed", z.flattenError(parsed.error).fieldErrors, 422),
    };
  }
  return { ok: true, data: parsed.data as z.output<S>, response: null };
};

export const parseQuery = async <S extends z.ZodType>(
  request: NextRequest,
  schema: S,
): Promise<Parsed<z.output<S>>> => {
  const raw = Object.fromEntries(request.nextUrl.searchParams.entries());
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      data: null,
      response: errorResponse("Validation failed", z.flattenError(parsed.error).fieldErrors, 422),
    };
  }
  return { ok: true, data: parsed.data as z.output<S>, response: null };
};

// Returns a 400 response when the route param is not a UUID, otherwise null.
export const invalidId = (id: string) =>
  z.uuid().safeParse(id).success ? null : errorResponse("Invalid ID", null, 400);

// Single place that turns thrown errors into JSON responses.
export const toErrorResponse = (error: unknown, context: string) => {
  if (error instanceof ServiceError) {
    return errorResponse(error.message, error.details, error.status);
  }
  const code = (error as { code?: string })?.code;
  if (code === "P2002") return errorResponse("A record with the same unique value already exists", null, 409);
  if (code === "P2025") return errorResponse("Record not found", null, 404);
  console.error(context, error);
  return errorResponse("An unexpected error occurred", null, 500);
};
