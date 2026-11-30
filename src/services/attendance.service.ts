import type { z } from "zod";

import { Prisma } from "@/generated/prisma/client";
import prisma from "@/lib/prisma";
import { ServiceError } from "@/lib/service-error";
import { pageMeta, skipTake } from "@/lib/pagination";
import { isElevated } from "@/lib/permissions";
import type { RequestUser } from "@/lib/type/requestUser";
import * as v from "@/lib/validations/salon.validation";

const dayOnly = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

const minutesBetween = (a: Date, b: Date) => Math.max(0, Math.round((b.getTime() - a.getTime()) / 60_000));

// Computes worked / late / early / overtime minutes from the shift.
const computeMinutes = async (
  checkIn: Date,
  checkOut: Date | null,
  shiftId: string | null,
) => {
  const shift = shiftId ? await prisma.workShift.findUnique({ where: { id: shiftId } }) : null;
  const worked = checkOut ? minutesBetween(checkIn, checkOut) : 0;

  let late = 0;
  let early = 0;
  let overtime = 0;

  if (shift) {
    const [sh, sm] = shift.startTime.split(":").map(Number);
    const [eh, em] = shift.endTime.split(":").map(Number);
    const startOfDay = dayOnly(checkIn);
    const shiftStart = new Date(startOfDay.getTime() + (sh * 60 + sm) * 60_000);
    const shiftEnd = new Date(startOfDay.getTime() + (eh * 60 + em) * 60_000);

    const lateBy = minutesBetween(shiftStart, checkIn);
    late = lateBy > shift.graceMinutes ? lateBy : 0;

    if (checkOut) {
      early = minutesBetween(checkOut, shiftEnd);
      overtime = minutesBetween(shiftEnd, checkOut);
      const netShift = minutesBetween(shiftStart, shiftEnd) - shift.breakMinutes;
      if (worked > netShift) overtime = Math.max(overtime, worked - netShift);
    }
  }

  return {
    workedMinutes: worked,
    lateMinutes: late,
    earlyLeaveMinutes: early,
    overtimeMinutes: overtime,
  };
};

// Check-in / check-out for the signed-in user. One record per person per day.
export const checkIn = async (user: RequestUser) => {
  const today = dayOnly(new Date());
  const existing = await prisma.attendanceRecord.findUnique({
    where: { userId_date: { userId: user.id, date: today } },
  });
  if (existing?.checkIn) throw new ServiceError("Already checked in today", 409);

  const profile = await prisma.staffProfile.findUnique({ where: { userId: user.id }, select: { shiftId: true } });
  const now = new Date();
  const metrics = await computeMinutes(now, null, profile?.shiftId ?? null);

  return prisma.attendanceRecord.upsert({
    where: { userId_date: { userId: user.id, date: today } },
    create: {
      userId: user.id,
      date: today,
      checkIn: now,
      status: metrics.lateMinutes > 0 ? "LATE" : "PRESENT",
      source: "APP",
      lateMinutes: metrics.lateMinutes,
    },
    update: {
      checkIn: now,
      status: metrics.lateMinutes > 0 ? "LATE" : "PRESENT",
      source: "APP",
      lateMinutes: metrics.lateMinutes,
    },
  });
};

export const checkOut = async (user: RequestUser) => {
  const today = dayOnly(new Date());
  const record = await prisma.attendanceRecord.findUnique({
    where: { userId_date: { userId: user.id, date: today } },
  });
  if (!record?.checkIn) throw new ServiceError("No check-in found for today", 409);
  if (record.checkOut) throw new ServiceError("Already checked out today", 409);

  const profile = await prisma.staffProfile.findUnique({ where: { userId: user.id }, select: { shiftId: true } });
  const now = new Date();
  const metrics = await computeMinutes(record.checkIn, now, profile?.shiftId ?? null);

  return prisma.attendanceRecord.update({
    where: { id: record.id },
    data: { checkOut: now, ...metrics },
  });
};

export const listAttendance = async (user: RequestUser, q: z.output<typeof v.attendanceListQuery>) => {
  const where: Prisma.AttendanceRecordWhereInput = {};
  if (isElevated(user)) {
    if (q.userId) where.userId = q.userId;
  } else {
    where.userId = user.id;
  }
  if (q.from || q.to) where.date = { ...(q.from && { gte: dayOnly(q.from) }), ...(q.to && { lte: dayOnly(q.to) }) };

  const [items, total] = await prisma.$transaction([
    prisma.attendanceRecord.findMany({
      where,
      ...skipTake(q.page, q.limit),
      orderBy: { date: "desc" },
    }),
    prisma.attendanceRecord.count({ where }),
  ]);
  return { items, pagination: pageMeta(q.page, q.limit, total) };
};

// Manual correction by a manager. Always leaves an edit trail (editedById).
export const correctAttendance = async (
  editor: RequestUser,
  recordId: string,
  patch: { status?: "PRESENT" | "LATE" | "HALF_DAY" | "ABSENT" | "ON_LEAVE" | "HOLIDAY" | "DAY_OFF"; note?: string | null },
) => {
  const record = await prisma.attendanceRecord.findUnique({ where: { id: recordId } });
  if (!record) throw new ServiceError("Attendance record not found", 404);
  return prisma.attendanceRecord.update({
    where: { id: recordId },
    data: { ...patch, editedById: editor.id, source: "MANUAL" },
  });
};
