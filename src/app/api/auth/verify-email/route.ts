import crypto from "crypto";
import { NextRequest } from "next/server";

import prisma from "@/lib/prisma";
import { verifyEmailSchema } from "@/lib/validations/auth.validation";
import { successResponse } from "@/lib/api-response";
import { route } from "@/lib/http/handler";
import { withMetrics } from "@/lib/with-metrics";

export const POST = withMetrics("/api/auth/verify-email", route(
          {
            body: verifyEmailSchema,
          },
          async (request: NextRequest, { body }) => {
            const { token } = body;

            const tokenHash = crypto
              .createHash("sha256")
              .update(token)
              .digest("hex");

            const verificationToken = await prisma.emailVerificationToken.findUnique({
              where: {
                tokenHash,
              },
              include: {
                user: {
                  select: {
                    id: true,
                    email: true,
                    firstName: true,
                    emailVerified: true,
                    status: true,
                  },
                },
              },
            });

            if (!verificationToken) {
              return successResponse(
                "Invalid or expired verification token",
                null,
                400,
              );
            }

            if (verificationToken.expiresAt.getTime() < Date.now()) {
              await prisma.emailVerificationToken.delete({
                where: {
                  id: verificationToken.id,
                },
              });

              return successResponse(
                "Verification token has expired",
                null,
                400,
              );
            }

            if (verificationToken.user.emailVerified) {
              await prisma.emailVerificationToken.delete({
                where: {
                  id: verificationToken.id,
                },
              });

              return successResponse(
                "Email is already verified",
                null,
                200,
              );
            }

            const verifiedUser = await prisma.$transaction(async (tx) => {
              const user = await tx.user.update({
                where: {
                  id: verificationToken.userId,
                },
                data: {
                  emailVerified: true,
                  status: "ACTIVE",
                },
                select: {
                  id: true,
                  email: true,
                  firstName: true,
                  lastName: true,
                  role: true,
                  status: true,
                  emailVerified: true,
                  createdAt: true,
                },
              });

              await tx.emailVerificationToken.delete({
                where: {
                  id: verificationToken.id,
                },
              });

              return user;
            });

            return successResponse(
              "Email verified successfully",
              {
                user: verifiedUser,
              },
              200,
            );
          },
        ));

