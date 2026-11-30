import type { z } from "zod";

import { Prisma } from "@/generated/prisma/client";
import prisma from "@/lib/prisma";
import { ServiceError } from "@/lib/service-error";
import { pageMeta, skipTake } from "@/lib/pagination";
import * as v from "@/lib/validations/salon.validation";

const STAFF_ROLE_FOR_PROFILE = ["STAFF", "MANAGER", "ACCOUNTANT", "SALON_OWNER", "ADMIN"];

const publicSelect = {
  id: true,
  designation: true,
  department: true,
  specialties: true,
  bio: true,
  isBookable: true,
  ratingAverage: true,
  ratingCount: true,
  user: { select: { id: true, firstName: true, lastName: true, avatar: true } },
} satisfies Prisma.StaffProfileSelect;

// Management view: adds contact, pay settings, shift and bank details.
const adminSelect = {
  ...publicSelect,
  employeeNo: true,
  employmentType: true,
  joinDate: true,
  resignDate: true,
  salaryType: true,
  basicSalary: true,
  commissionRate: true,
  fixedAllowance: true,
  shift: true,
  bankAccounts: true,
  user: { select: { id: true, firstName: true, lastName: true, email: true, role: true, status: true } },
} satisfies Prisma.StaffProfileSelect;

// Public listing: only bookable people. Pay and ID fields are never selected here.
export const listStaff = async (q: z.output<typeof v.staffListQuery>, includeAll: boolean) => {
  const where: Prisma.StaffProfileWhereInput = includeAll || !q.bookableOnly ? {} : { isBookable: true };
  const [items, total] = await prisma.$transaction([
    prisma.staffProfile.findMany({
      where,
      ...skipTake(q.page, q.limit),
      orderBy: { user: { firstName: "asc" } },
      select: includeAll ? adminSelect : publicSelect,
    }),
    prisma.staffProfile.count({ where }),
  ]);
  return { items, pagination: pageMeta(q.page, q.limit, total) };
};

export const getStaffProfile = async (id: string, full: boolean) => {
  const profile = await prisma.staffProfile.findUnique({
    where: { id },
    select: full ? adminSelect : publicSelect,
  });
  if (!profile || (!full && !profile.isBookable)) throw new ServiceError("Staff profile not found", 404);
  return profile;
};

export const createStaffProfile = async (input: z.output<typeof v.createStaffSchema>) => {
  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true, role: true } });
  if (!user) throw new ServiceError("User not found", 404);
  if (!STAFF_ROLE_FOR_PROFILE.includes(user.role)) {
    throw new ServiceError("Promote the user to a staff role before creating a profile", 422);
  }
  const existing = await prisma.staffProfile.findUnique({ where: { userId: input.userId }, select: { id: true } });
  if (existing) throw new ServiceError("This user already has a staff profile", 409);

  const count = await prisma.staffProfile.count();
  const employeeNo = `EMP-${String(count + 1).padStart(4, "0")}`;

  return prisma.staffProfile.create({ data: { ...input, employeeNo, joinDate: input.joinDate } });
};

export const updateStaffProfile = async (id: string, input: z.output<typeof v.updateStaffSchema>) => {
  const exists = await prisma.staffProfile.findUnique({ where: { id }, select: { id: true } });
  if (!exists) throw new ServiceError("Staff profile not found", 404);
  return prisma.staffProfile.update({ where: { id }, data: input });
};
