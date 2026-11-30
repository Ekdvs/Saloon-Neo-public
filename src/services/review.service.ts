import type { z } from "zod";

import { Prisma } from "@/generated/prisma/client";
import prisma from "@/lib/prisma";
import { ServiceError } from "@/lib/service-error";
import { pageMeta, skipTake } from "@/lib/pagination";
import { isElevated } from "@/lib/permissions";
import type { RequestUser } from "@/lib/type/requestUser";
import * as v from "@/lib/validations/salon.validation";

// Recomputes denormalised rating stats from APPROVED reviews only.
const refreshRatings = async (tx: Prisma.TransactionClient, review: {
  serviceId: string | null;
  productId: string | null;
  staffId: string | null;
}) => {
  const stats = async (where: Prisma.ReviewWhereInput) => {
    const agg = await tx.review.aggregate({
      where: { ...where, status: "APPROVED" },
      _avg: { rating: true },
      _count: { _all: true },
    });
    return {
      ratingAverage: new Prisma.Decimal((agg._avg.rating ?? 0).toFixed(2)),
      ratingCount: agg._count._all,
    };
  };

  if (review.serviceId) {
    await tx.service.update({ where: { id: review.serviceId }, data: await stats({ serviceId: review.serviceId }) });
  }
  if (review.productId) {
    await tx.product.update({ where: { id: review.productId }, data: await stats({ productId: review.productId }) });
  }
  if (review.staffId) {
    await tx.staffProfile.updateMany({
      where: { userId: review.staffId },
      data: await stats({ staffId: review.staffId }),
    });
  }
};

// Verified = the reviewer really had an order / appointment with this target.
const verify = async (user: RequestUser, input: z.output<typeof v.createReviewSchema>) => {
  if (input.targetType === "PRODUCT") {
    if (!input.productId) throw new ServiceError("productId is required", 422);
    const bought = await prisma.orderItem.findFirst({
      where: { productId: input.productId, order: { placedByUserId: user.id, deliveryStatus: "DELIVERED" } },
      select: { orderId: true },
    });
    return { verified: !!bought, orderId: bought?.orderId ?? null };
  }
  if (input.targetType === "SERVICE" || input.targetType === "STAFF") {
    if (!input.appointmentId) return { verified: false, orderId: null };
    const appt = await prisma.appointment.findFirst({
      where: { id: input.appointmentId, placedByUserId: user.id, status: "COMPLETED" },
      include: { services: true },
    });
    if (!appt) throw new ServiceError("Appointment not found or not completed", 404);
    if (input.targetType === "SERVICE" && input.serviceId && !appt.services.some((s) => s.serviceId === input.serviceId)) {
      throw new ServiceError("That service was not part of this appointment", 422);
    }
    if (input.targetType === "STAFF" && input.staffId !== appt.assignedToUserId) {
      throw new ServiceError("That staff member did not serve this appointment", 422);
    }
    return { verified: true, orderId: null };
  }
  return { verified: false, orderId: null };
};

// Customers may submit a review; it stays PENDING until a manager approves it.
export const createReview = async (user: RequestUser, input: z.output<typeof v.createReviewSchema>) => {
  const { verified, orderId } = await verify(user, input);
  try {
    return await prisma.review.create({
      data: {
        ...input,
        reviewerId: user.id,
        isVerified: verified,
        orderId: input.targetType === "PRODUCT" ? orderId : (input.orderId ?? null),
        appointmentId: input.appointmentId ?? null,
      },
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") {
      throw new ServiceError("You have already reviewed this product", 409);
    }
    throw error;
  }
};

export const listReviews = async (user: RequestUser | null, q: z.output<typeof v.reviewListQuery>) => {
  const elevated = !!user && isElevated(user);
  const where: Prisma.ReviewWhereInput = {
    ...(q.targetType && { targetType: q.targetType }),
    ...(elevated && q.status ? { status: q.status } : { status: "APPROVED" }),
  };
  const [items, total] = await prisma.$transaction([
    prisma.review.findMany({
      where,
      ...skipTake(q.page, q.limit),
      orderBy: { createdAt: "desc" },
      include: { reviewer: { select: { id: true, firstName: true, lastName: true, avatar: true } } },
    }),
    prisma.review.count({ where }),
  ]);
  return { items, pagination: pageMeta(q.page, q.limit, total) };
};

// Staff can reply to reviews of their own work; managers can moderate any review.
export const moderateReview = async (
  user: RequestUser,
  id: string,
  input: z.output<typeof v.moderateReviewSchema>,
) => {
  const review = await prisma.review.findUnique({ where: { id } });
  if (!review) throw new ServiceError("Review not found", 404);

  const ownsStaffReview = review.staffId === user.id;
  if (!isElevated(user) && !ownsStaffReview) throw new ServiceError("Forbidden", 403);
  if (!isElevated(user) && input.status !== review.status) {
    throw new ServiceError("Only managers can change review status", 403);
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.review.update({
      where: { id },
      data: {
        status: input.status,
        ...(input.replyText !== undefined && {
          replyText: input.replyText,
          repliedById: user.id,
          repliedAt: new Date(),
        }),
      },
    });
    await refreshRatings(tx, updated);
    return updated;
  });
};
