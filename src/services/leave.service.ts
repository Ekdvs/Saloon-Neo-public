import type { z } from "zod";

import { Prisma } from "@/generated/prisma/client";
import prisma from "@/lib/prisma";
import { ServiceError } from "@/lib/service-error";
import { pageMeta, skipTake } from "@/lib/pagination";
import { isElevated } from "@/lib/permissions";
import type { RequestUser } from "@/lib/type/requestUser";
import * as v from "@/lib/validations/salon.validation";

const startOfToday = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};

export const requestLeave = async (user: RequestUser, input: z.output<typeof v.leaveRequestSchema>) => {
  if (input.startDate < startOfToday()) throw new ServiceError("Leave cannot start in the past", 422);

  // No overlapping active leave for the same person.
  const clash = await prisma.leave.findFirst({
    where: {
      userId: user.id,
      leaveStatus: { in: ["PENDING", "APPROVED"] },
      startDate: { lte: input.endDate },
      endDate: { gte: input.startDate },
    },
    select: { id: true },
  });
  if (clash) throw new ServiceError("You already have leave overlapping these dates", 409);

  return prisma.leave.create({ data: { ...input, userId: user.id } });
};

export const listLeave = async (user: RequestUser, q: z.output<typeof v.leaveListQuery>) => {
  const where: Prisma.LeaveWhereInput = {
    ...(isElevated(user) ? {} : { userId: user.id }),
    ...(q.status && { leaveStatus: q.status }),
  };
  const [items, total] = await prisma.$transaction([
    prisma.leave.findMany({
      where,
      ...skipTake(q.page, q.limit),
      orderBy: { startDate: "desc" },
      include: { user: { select: { id: true, firstName: true, lastName: true } } },
    }),
    prisma.leave.count({ where }),
  ]);
  return { items, pagination: pageMeta(q.page, q.limit, total) };
};

// Owner of the request may cancel before it starts. Managers approve or reject.
// Approved leave marks the attendance days as ON_LEAVE.
export const decideLeave = async (
  user: RequestUser,
  id: string,
  next: "APPROVED" | "REJECTED" | "CANCELLED",
) => {
  return prisma.$transaction(async (tx) => {
    const leave = await tx.leave.findUnique({ where: { id } });
    if (!leave) throw new ServiceError("Leave request not found", 404);

    const isOwner = leave.userId === user.id;
    if (next === "CANCELLED") {
      if (!isOwner && !isElevated(user)) throw new ServiceError("Forbidden", 403);
      if (leave.startDate <= startOfToday()) throw new ServiceError("Leave that has started cannot be cancelled", 409);
    } else if (!isElevated(user)) {
      throw new ServiceError("Only managers can approve or reject leave", 403);
    } else if (isOwner) {
      throw new ServiceError("You cannot approve your own leave", 403);
    }

    if (leave.leaveStatus !== "PENDING" && !(next === "CANCELLED" && leave.leaveStatus === "APPROVED")) {
      throw new ServiceError(`Leave is already ${leave.leaveStatus.toLowerCase()}`, 409);
    }

    const updated = await tx.leave.update({
      where: { id },
      data: { leaveStatus: next, approverId: next === "CANCELLED" ? leave.approverId : user.id },
    });

    if (next === "APPROVED" || (next === "CANCELLED" && leave.leaveStatus === "APPROVED")) {
      await syncAttendance(tx, updated);
    }
    return updated;
  });
};

// Keeps attendance in step with leave: approved days → ON_LEAVE, cancelled → rows removed.
const syncAttendance = async (
  tx: Prisma.TransactionClient,
  leave: { id: string; userId: string; startDate: Date; endDate: Date; leaveStatus: string },
) => {
  const days: Date[] = [];
  for (let d = new Date(leave.startDate); d <= leave.endDate; d = new Date(d.getTime() + 86_400_000)) {
    days.push(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())));
  }

  if (leave.leaveStatus === "APPROVED") {
    for (const date of days) {
      await tx.attendanceRecord.upsert({
        where: { userId_date: { userId: leave.userId, date } },
        create: { userId: leave.userId, date, status: "ON_LEAVE", source: "APP", leaveId: leave.id },
        update: { status: "ON_LEAVE", leaveId: leave.id },
      });
    }
  } else {
    await tx.attendanceRecord.deleteMany({
      where: { leaveId: leave.id, checkIn: null },
    });
    await tx.attendanceRecord.updateMany({
      where: { leaveId: leave.id },
      data: { leaveId: null, status: "ABSENT" },
    });
  }
};
