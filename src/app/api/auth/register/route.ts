import bcrypt from "bcryptjs";
import crypto from "crypto";
import { NextRequest } from "next/server";

import { registerSchema } from "@/lib/validations/auth.validation";
import { successResponse } from "@/lib/api-response";
import prisma from "@/lib/prisma";
import { route } from "@/lib/http/handler";
import { withMetrics } from "@/lib/with-metrics";

const BCRYPT_ROUNDS = 12;
const VERIFICATION_TOKEN_TTL = 15 * 60 * 1000; // 15 minutes

export const POST = withMetrics("/api/auth/register", route(
          {
            body: registerSchema,
          },
          async (request: NextRequest, { body }) => {
            const { firstName, lastName, email, phone, password } = body;

            const normalizedEmail = email.trim().toLowerCase();
            const normalizedPhone = phone && phone.trim().length > 0 ? phone.trim() : null;
            const normalizedLastName = lastName && lastName.trim().length > 0 ? lastName.trim() : null;

            const existingUser = await prisma.user.findUnique({
              where: {
                email: normalizedEmail,
              },
              select: {
                id: true,
                emailVerified: true,
              },
            });

            if (existingUser) {
              return successResponse(
                "If this email can be registered, a verification email will be sent.",
                null,
                201,
              );
            }

            if (normalizedPhone) {
              const existingPhone = await prisma.user.findUnique({
                where: {
                  phone: normalizedPhone,
                },
                select: {
                  id: true,
                },
              });

              if (existingPhone) {
                return successResponse(
                  "If this information can be registered, a verification email will be sent.",
                  null,
                  201,
                );
              }
            }

            const passwordHash = await bcrypt.hash(
              password,
              BCRYPT_ROUNDS,
            );

            const verificationToken =
              crypto.randomBytes(32).toString("hex");

            const verificationTokenHash =
              crypto
                .createHash("sha256")
                .update(verificationToken)
                .digest("hex");

            const expiresAt = new Date(
              Date.now() + VERIFICATION_TOKEN_TTL,
            );

            const user = await prisma.$transaction(
              async (tx) => {
                const newUser = await tx.user.create({
                  data: {
                    email: normalizedEmail,
                    password: passwordHash,
                    firstName: firstName.trim(),
                    lastName: normalizedLastName,
                    phone: normalizedPhone,
                    role: "CUSTOMER",
                    status: "INACTIVE",
                    privileges: [],
                    emailVerified: false,
                  },
                  select: {
                    id: true,
                    email: true,
                    firstName: true,
                    lastName: true,
                    createdAt: true,
                  },
                });

                await tx.emailVerificationToken.create({
                  data: {
                    tokenHash: verificationTokenHash,
                    userId: newUser.id,
                    expiresAt,
                  },
                });

                return newUser;
              },
            );

            const verificationUrl =
              `${process.env.NEXT_PUBLIC_APP_URL}` +
              `/verify-email?token=${verificationToken}`;

            void verificationUrl;

            return successResponse(
              "Registration successful. Please check your email to verify your account.",
              {
                user: {
                  id: user.id,
                  email: user.email,
                  firstName: user.firstName,
                  lastName: user.lastName,
                  createdAt: user.createdAt,
                },
              },
              201,
            );
          },
        ));
