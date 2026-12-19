import { NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { successResponse, errorResponse } from "@/lib/api-response";
import { route } from "@/lib/http/handler";
import { updateUserSchema, userIdSchema } from "@/lib/validations/user.validation";
import { z } from "zod";
import { withMetrics } from "@/lib/with-metrics";

export const GET = withMetrics("/api/users/[id]", route(
          {
            auth: true,
            query: userIdSchema,
          },
          async (request: NextRequest, { query, user: currentUser }) => {
            const { id } = query;

            const user = await prisma.user.findUnique({
              where: { id },
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                phone: true,
                avatar: true,
                role: true,
                status: true,
                emailVerified: true,
                privileges: true,
                createdAt: true,
                updatedAt: true,
                lastLogin: true,
              },
            });

            if (!user) return errorResponse("User not found", null, 404);

            const isOwnProfile = currentUser?.id === id;
            if (!isOwnProfile) {
              // Logic for checking 'user:read' permission
              // Assuming requireUser() in handler.ts doesn't check specific privileges yet.
              // Need a way to check privileges here.
              // The old code used `isPrivileged(request, ["user:read"])`.
              // The `route` wrapper handles roles, but maybe not granular privileges?
              // For now, let's keep the old check for granular privileges if possible,
              // or check if we can extend the handler.
              // Actually, looking at handler.ts, `user` is passed to the handler.
              // So we can check privileges using `user.privileges`.

              const hasPermission = currentUser?.privileges.includes("user:read");
              if (!hasPermission) return errorResponse("Forbidden", null, 403);
            }

            return successResponse("User fetched successfully", { user }, 200);
          }
        ));

export const PATCH = withMetrics("/api/users/[id]", route(
          {
            auth: true,
            query: userIdSchema,
            body: updateUserSchema,
          },
          async (request: NextRequest, { query, body, user: currentUser }) => {
            const { id } = query;
            const data = body;

            const existingUser = await prisma.user.findUnique({
              where: { id },
              select: { id: true, role: true, status: true },
            });

            if (!existingUser) return errorResponse("User not found", null, 404);

            const isOwnProfile = currentUser?.id === id;

            // Permissions check
            const hasRoleChange = data.role !== undefined;
            const hasStatusChange = data.status !== undefined;
            const hasPrivilegesChange = data.privileges !== undefined;
            const hasProfileChanges = data.firstName !== undefined || data.lastName !== undefined || data.phone !== undefined || data.avatar !== undefined;

            if (hasRoleChange && !currentUser?.privileges.includes("user:role")) return errorResponse("Forbidden", null, 403);
            if (hasStatusChange && !currentUser?.privileges.includes("user:status")) return errorResponse("Forbidden", null, 403);
            if (hasPrivilegesChange && !currentUser?.privileges.includes("user:privileges")) return errorResponse("Forbidden", null, 403);
            if (!isOwnProfile && hasProfileChanges && !currentUser?.privileges.includes("user:update")) return errorResponse("Forbidden", null, 403);
            if (isOwnProfile && (hasRoleChange || hasStatusChange || hasPrivilegesChange)) return errorResponse("Forbidden", null, 403);

            const updatedUser = await prisma.user.update({
              where: { id },
              data,
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                phone: true,
                avatar: true,
                role: true,
                status: true,
                emailVerified: true,
                privileges: true,
                createdAt: true,
                updatedAt: true,
                lastLogin: true,
              },
            });

            return successResponse("User updated successfully", { user: updatedUser }, 200);
          }
        ));
