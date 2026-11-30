
import type { z } from "zod";

import { Prisma, PaymentMethod, PaymentStatus } from "@/generated/prisma/client";
import prisma from "@/lib/prisma";
import { ServiceError } from "@/lib/service-error";
import { pageMeta, skipTake } from "@/lib/pagination";
import { isElevated, isStaffUser } from "@/lib/permissions";
import type { RequestUser } from "@/lib/type/requestUser";
import * as v from "@/lib/validations/salon.validation";

const appointmentInclude = {
  services: true,
  assignedTo: { select: { id: true, firstName: true, lastName: true } },
  placedBy: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.AppointmentInclude;

const overlaps = (aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) => aStart < bEnd && bStart < aEnd;

// Books a slot. Duration comes from the services, not the client.
// The staff double-booking check and the insert share one serializable transaction.
export const createAppointment = async (user: RequestUser, input: z.output<typeof v.createAppointmentSchema>) => {
  const start = new Date(input.startTime);
  if (start.getTime() <= Date.now()) throw new ServiceError("Appointment must be in the future", 422);

  const staff = await prisma.staffProfile.findUnique({
    where: { userId: input.assignedToUserId },
    select: { isBookable: true, user: { select: { status: true } } },
  });
  if (!staff || !staff.isBookable || staff.user.status !== "ACTIVE") {
    throw new ServiceError("Selected staff member is not available for booking", 409);
  }

  // Resolve each line to a live service/variant and snapshot its price.
  const lines: {
    serviceId: string;
    variantId: string | null;
    serviceName: string;
    variantName: string | null;
    price: Prisma.Decimal;
    estimatedDuration: number;
  }[] = [];

  for (const line of input.services) {
    const service = await prisma.service.findUnique({ where: { id: line.serviceId }, include: { variants: true } });
    if (!service || service.status !== "ACTIVE") throw new ServiceError("A selected service is unavailable", 409);

    if (line.variantId) {
      const variant = service.variants.find((x) => x.id === line.variantId);
      if (!variant || variant.status !== "ACTIVE") throw new ServiceError("A selected variant is unavailable", 409);
      lines.push({
        serviceId: service.id,
        variantId: variant.id,
        serviceName: service.name,
        variantName: variant.name,
        price: variant.price,
        estimatedDuration: variant.estimatedDuration,
      });
    } else {
      lines.push({
        serviceId: service.id,
        variantId: null,
        serviceName: service.name,
        variantName: null,
        price: service.price,
        estimatedDuration: service.estimatedDuration,
      });
    }
  }

  const duration = lines.reduce((sum, l) => sum + l.estimatedDuration, 0);
  const end = new Date(start.getTime() + duration * 60_000);
  const total = lines.reduce((sum, l) => sum.add(l.price), new Prisma.Decimal(0));

  const id = await prisma.$transaction(
    async (tx) => {
      // Overlap check: any active appointment for this staff member whose window intersects ours.
      const clashes = await tx.appointment.findMany({
        where: {
          assignedToUserId: input.assignedToUserId,
          status: { in: ["PENDING", "CONFIRMED"] },
          startTime: { lt: end },
          endTime: { gt: start },
        },
        select: { id: true, startTime: true, endTime: true },
      });
      if (clashes.some((c) => overlaps(start, end, c.startTime, c.endTime))) {
        throw new ServiceError("That time slot is no longer available", 409);
      }

      // Payment row first; the appointment links to it via paymentId.
      const payment = await tx.payment.create({
        data: {
          paidAmount: total,
          paymentMethod: PaymentMethod.CASH,
          paymentStatus: PaymentStatus.PENDING,
          paidByUserId: user.id,
        },
        select: { id: true },
      });

      const appt = await tx.appointment.create({
        data: {
          paymentId: payment.id,
          placedByUserId: user.id,
          assignedToUserId: input.assignedToUserId,
          date: new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())),
          startTime: start,
          endTime: end,
          duration,
          totalAmount: total,
          note: input.note,
          services: { create: lines },
        },
        select: { id: true },
      });
      return appt.id;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );

  return getAppointment(user, id);
};

export const listAppointments = async (user: RequestUser, q: z.output<typeof v.appointmentListQuery>) => {
  const where: Prisma.AppointmentWhereInput = {};

  if (isElevated(user)) {
    if (q.assignedToUserId) where.assignedToUserId = q.assignedToUserId;
  } else if (isStaffUser(user)) {
    where.assignedToUserId = user.id;
  } else {
    where.placedByUserId = user.id;
  }

  if (q.status) where.status = q.status;
  if (q.from || q.to) where.startTime = { ...(q.from && { gte: q.from }), ...(q.to && { lte: q.to }) };

  const [items, total] = await prisma.$transaction([
    prisma.appointment.findMany({
      where,
      ...skipTake(q.page, q.limit),
      orderBy: { startTime: "asc" },
      include: appointmentInclude,
    }),
    prisma.appointment.count({ where }),
  ]);
  return { items, pagination: pageMeta(q.page, q.limit, total) };
};

const canSee = (user: RequestUser, appt: { placedByUserId: string; assignedToUserId: string }) =>
  isElevated(user) || appt.placedByUserId === user.id || appt.assignedToUserId === user.id;

export const getAppointment = async (user: RequestUser, id: string) => {
  const appt = await prisma.appointment.findUnique({ where: { id }, include: appointmentInclude });
  if (!appt || !canSee(user, appt)) throw new ServiceError("Appointment not found", 404);
  return appt;
};

// Allowed transitions. Customers can only cancel; staff move it through to completion.
const TRANSITIONS: Record<string, string[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["COMPLETED", "CANCELLED", "NO_SHOW"],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

export const updateAppointmentStatus = async (
  user: RequestUser,
  id: string,
  next: z.output<typeof v.appointmentStatusSchema>["status"],
) => {
  const appt = await prisma.appointment.findUnique({ where: { id } });
  if (!appt || !canSee(user, appt)) throw new ServiceError("Appointment not found", 404);

  const isCustomer = appt.placedByUserId === user.id && !isElevated(user) && !isStaffUser(user);
  if (isCustomer && next !== "CANCELLED") throw new ServiceError("Customers can only cancel appointments", 403);

  if (!TRANSITIONS[appt.status].includes(next)) {
    throw new ServiceError(`Cannot change appointment from ${appt.status} to ${next}`, 409);
  }

  return prisma.appointment.update({
    where: { id },
    data: {
      status: next,
      ...(next === "COMPLETED" && { doneByUserId: user.id }),
    },
    include: appointmentInclude,
  });
};
