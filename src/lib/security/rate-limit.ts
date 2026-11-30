import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/api-response";

interface RateLimitStore {
  [key: string]: {
    count: number;
    resetTime: number;
  };
}

const store: RateLimitStore = {};

export async function rateLimit(
  request: NextRequest,
  limit: number = 60,
  windowMs: number = 60000,
  keyPrefix: string = "rl"
): Promise<{ ok: boolean; response: NextResponse | null }> {
  const ip = request.headers.get("x-forwarded-for") || "anonymous";
  const key = `${keyPrefix}:${ip}`;
  const now = Date.now();

  if (!store[key] || store[key].resetTime < now) {
    store[key] = {
      count: 1,
      resetTime: now + windowMs,
    };
    return { ok: true, response: null };
  }

  store[key].count++;

  if (store[key].count > limit) {
    return {
      ok: false,
      response: await errorResponse("Too many requests. Please try again later.", null, 429),
    };
  }

  return { ok: true, response: null };
}
