import { successResponse } from "@/lib/api-response";
import prisma from "@/lib/prisma";
import { route } from "@/lib/http/handler";
import { paginationSchema } from "@/lib/validations/pagination.validation";
import { NextRequest } from "next/server";
import { withMetrics } from "@/lib/with-metrics";

export const GET = withMetrics("/api/users", route(
          {
            auth: true,
            roles: ["ADMIN", "SALON_OWNER", "MANAGER", "STAFF"],
            query: paginationSchema,
          },
          async (request: NextRequest, { query }) => {
            const { page, limit } = query;
            const skip = (page - 1) * limit;

            // Fetch users + total count in parallel
            const [users, totalUsers] = await Promise.all([
              prisma.user.findMany({
                skip,
                take: limit,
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
                orderBy: {
                  createdAt: "desc",
                },
              }),
              prisma.user.count(),
            ]);

            const totalPages = Math.ceil(totalUsers / limit);

            if (page > totalPages && totalUsers > 0) {
              return successResponse("Page number exceeds total pages", {
                users: [],
                pagination: {
                  currentPage: page,
                  pageSize: limit,
                  totalUsers,
                  totalPages,
                  hasNextPage: false,
                  hasPreviousPage: totalPages > 0,
                },
              }, 200);
            }

            return successResponse(
              "Users fetched successfully",
              {
                users,
                pagination: {
                  currentPage: page,
                  pageSize: limit,
                  totalUsers,
                  totalPages,
                  hasNextPage: page < totalPages,
                  hasPreviousPage: page > 1,
                },
              },
              200,
            );
          }
        ));
