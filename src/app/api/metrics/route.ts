import { NextRequest, NextResponse } from "next/server";
import { registry } from "@/lib/metrics";

export const runtime = "nodejs"; // prom-client needs Node APIs
export const dynamic = "force-dynamic";

export const GET = async (request: NextRequest) => {
  const token = process.env.METRICS_TOKEN;
  if (!token) {
    return NextResponse.json({ message: "Metrics disabled" }, { status: 404 });
  }

  const auth = request.headers.get("authorization");
  if (auth !== `Bearer ${token}`) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  return new NextResponse(await registry.metrics(), {
    status: 200,
    headers: {
      "Content-Type": registry.contentType,
      "Cache-Control": "no-store",
    },
  });
};