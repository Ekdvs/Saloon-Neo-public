import { NextRequest, NextResponse } from "next/server";

export function proxy(request: NextRequest) {
  const response = NextResponse.next();

  // Security headers
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  response.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");

  // CSRF origin check for state-changing requests
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const isApiRoute = request.nextUrl.pathname.startsWith("/api/");
  const isExempt = request.nextUrl.pathname.startsWith("/api/payments/payhere/notify") || request.nextUrl.pathname.startsWith("/api/cron/");

  if (isApiRoute && !isExempt && origin && host && new URL(origin).host !== host) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  return response;
}