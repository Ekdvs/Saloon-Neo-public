import { cookies } from "next/headers";
import bcrypt from "bcryptjs";

import { generateAccessToken, generateRefreshToken } from "@/lib/jwt";
import { loginSchema } from "@/lib/validations/auth.validation";
import { successResponse, errorResponse } from "@/lib/api-response";
import prisma from "@/lib/prisma";
import { route } from "@/lib/http/handler";
import { withMetrics } from "@/lib/with-metrics";

const BCRYPT_ROUNDS = 12;
const ACCESS_TOKEN_MAX_AGE = 60 * 15; // 15 minutes
const REFRESH_TOKEN_MAX_AGE = 60 * 60 * 24 * 30; // 30 days


let dummyHash: string | null = null;
const getDummyHash = () => {
  if (!dummyHash) dummyHash = bcrypt.hashSync("dummy-password", BCRYPT_ROUNDS);
  return dummyHash;
};

export const POST = withMetrics("/api/auth/login", route({
          body: loginSchema,
        }, async (request, { body }) => {
          // Validate the request body

          const { email, password } = body;

          //zod

          // Normalise email the same way registration does
          const normalizedEmail = email.trim().toLowerCase();

          const userFromDb = await prisma.user.findUnique({
            where: {
              email: normalizedEmail,
            },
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
              lastLogin: true,
            },
          });

          
          const passwordValid = await bcrypt.compare(
            password,
            userFromDb?.password ?? getDummyHash(),
          );

          if (!userFromDb || !userFromDb.password || !passwordValid) {
            return errorResponse("Invalid email or password", null, 401);
          }

          // Only reveal account state after the correct password was supplied
          if (!userFromDb.emailVerified) {
            return errorResponse(
              "Please verify your email address before logging in",
              null,
              403,
            );
          }

          if (userFromDb.status !== "ACTIVE") {
            return errorResponse(
              `Your account is ${userFromDb.status.toLowerCase()}`,
              null,
              403,
            );
          }

          const loginTime = new Date();

          await prisma.user.update({
            where: {
              id: userFromDb.id,
            },
            data: {
              lastLogin: loginTime,
            },
            select: {
              id: true,
            },
          });

          const accessToken = generateAccessToken({
            userId: userFromDb.id,
            email: userFromDb.email,
          });

          const refreshToken = generateRefreshToken({
            userId: userFromDb.id,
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
                id: userFromDb.id,
                email: userFromDb.email,
                firstName: userFromDb.firstName,
                lastName: userFromDb.lastName,
                phone: userFromDb.phone,
                avatar: userFromDb.avatar,
                role: userFromDb.role,
                status: userFromDb.status,
                emailVerified: userFromDb.emailVerified,
                privileges: userFromDb.privileges,
                lastLogin: loginTime,
              },
            },
            200,
          );
        }));
