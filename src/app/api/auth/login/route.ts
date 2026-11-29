import { NextRequest } from "next/server";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";

import { LoginInput, loginSchema } from "@/lib/validations/auth.validation";
import {
  generateAccessToken,
  generateRefreshToken,
} from "@/lib/jwt";

import {
  successResponse,
  errorResponse,
} from "@/lib/api-response";

import prisma from "@/lib/prisma";

const BCRYPT_ROUNDS = 12;
const ACCESS_TOKEN_MAX_AGE = 60 * 15; // 15 minutes
const REFRESH_TOKEN_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

// Compared against when the user doesn't exist, so response time is the same
// whether or not the email is registered (prevents user enumeration by timing).
let dummyHash: string | null = null;
const getDummyHash = () => {
  if (!dummyHash) dummyHash = bcrypt.hashSync("dummy-password", BCRYPT_ROUNDS);
  return dummyHash;
};

export const POST = async (request: NextRequest) => {
  try {
    let body: LoginInput;

    try {
      body = await request.json();
    } catch {
      return errorResponse("Invalid request body", null, 400);
    }

    const validation = loginSchema.safeParse(body);

    if (!validation.success) {
      return errorResponse(
        "Validation failed",
        validation.error.flatten().fieldErrors,
        422,
      );
    }

    const { email, password } = validation.data;

    // Registration stores lowercase emails, so login must normalise the same way
    const normalizedEmail = email.trim().toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        email: true,
        password: true,
        firstName: true,
        lastName: true,
        phone: true,
        avatar: true,
        role: true,
        status: true,
        emailVerified: true,
        privileges: true,
      },
    });

    // Always run one bcrypt compare, even for unknown users / passwordless accounts
    const passwordValid = await bcrypt.compare(
      password,
      user?.password ?? getDummyHash(),
    );

    if (!user || !user.password || !passwordValid) {
      return errorResponse("Invalid email or password", null, 401);
    }

    // Only reveal account state after the correct password was supplied
    if (!user.emailVerified) {
      return errorResponse(
        "Please verify your email address before logging in",
        null,
        403,
      );
    }

    if (user.status !== "ACTIVE") {
      return errorResponse(
        `Your account is ${user.status.toLowerCase()}`,
        null,
        403,
      );
    }

    const accessToken = generateAccessToken({
      userId: user.id,
      email: user.email,
    });

    const refreshToken = generateRefreshToken({
      userId: user.id,
    });

    const loginTime = new Date();

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLogin: loginTime },
      select: { id: true },
    });

    const isProduction = process.env.NODE_ENV === "production";
    const cookieStore = await cookies();

    cookieStore.set("accessToken", accessToken, {
      httpOnly: true,
      secure: isProduction,
      sameSite: "lax",
      path: "/",
      maxAge: ACCESS_TOKEN_MAX_AGE,
    });

    cookieStore.set("refreshToken", refreshToken, {
      httpOnly: true,
      secure: isProduction,
      sameSite: "lax",
      path: "/api/auth",
      maxAge: REFRESH_TOKEN_MAX_AGE,
    });

    // Never return the password hash
    return successResponse(
      "Login successful",
      {
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          phone: user.phone,
          avatar: user.avatar,
          role: user.role,
          status: user.status,
          emailVerified: user.emailVerified,
          privileges: user.privileges,
          lastLogin: loginTime,
        },
      },
      200,
    );
  } catch (error) {
    console.error("LOGIN_ERROR:", error);

    return errorResponse("Internal server error", null, 500);
  }
};