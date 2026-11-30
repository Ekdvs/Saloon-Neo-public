import { NextResponse } from "next/server";

export const successResponse = <T>(
  message: string,
  data: T,
  status = 200,
)=> {
  return NextResponse.json(
    {
      success: true,
      message,
      data,
      error: null,
    },
    { status },
  );
}

export const errorResponse = (
  message: string,
  error?: unknown,
  status = 400,
) => {
  return NextResponse.json(
    {
      success: false,
      message,
      data: null,
      error: error ?? null,
    },
    { status },
  );
}