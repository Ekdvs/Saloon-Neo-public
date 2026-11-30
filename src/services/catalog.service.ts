import type { z } from "zod";

import prisma from "@/lib/prisma";
import { ServiceError } from "@/lib/service-error";
import { pageMeta, skipTake } from "@/lib/pagination";
import * as v from "@/lib/validations/salon.validation";

export const listServices = async (q: z.output<typeof v.serviceListQuery>, canSeeInactive: boolean) => {
  const where = {
    ...(q.category && { category: q.category }),
    ...(q.search && { name: { contains: q.search, mode: "insensitive" as const } }),
    ...(canSeeInactive && q.includeInactive ? {} : { status: "ACTIVE" as const }),
  };
  const [items, total] = await prisma.$transaction([
    prisma.service.findMany({
      where,
      ...skipTake(q.page, q.limit),
      orderBy: { name: "asc" },
      include: {
        variants: { where: canSeeInactive ? {} : { status: "ACTIVE" }, orderBy: { price: "asc" } },
        media: { orderBy: { sortOrder: "asc" } },
      },
    }),
    prisma.service.count({ where }),
  ]);
  return { items, pagination: pageMeta(q.page, q.limit, total) };
};

export const getService = async (id: string, canSeeInactive: boolean) => {
  const service = await prisma.service.findUnique({
    where: { id },
    include: {
      variants: { where: canSeeInactive ? {} : { status: "ACTIVE" }, orderBy: { price: "asc" } },
      media: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!service || (!canSeeInactive && service.status !== "ACTIVE")) {
    throw new ServiceError("Service not found", 404);
  }
  return service;
};

export const createService = (input: z.output<typeof v.createServiceSchema>) =>
  prisma.service.create({ data: input });

export const updateService = async (id: string, input: z.output<typeof v.updateServiceSchema>) => {
  await ensureService(id);
  return prisma.service.update({ where: { id }, data: input });
};

// Soft delete: appointments keep their snapshots, so the row is never removed.
export const discontinueService = async (id: string) => {
  await ensureService(id);
  return prisma.service.update({ where: { id }, data: { status: "DISCONTINUED" } });
};

const ensureService = async (id: string) => {
  const exists = await prisma.service.findUnique({ where: { id }, select: { id: true } });
  if (!exists) throw new ServiceError("Service not found", 404);
};

export const createVariant = async (serviceId: string, input: z.output<typeof v.createVariantSchema>) => {
  await ensureService(serviceId);
  return prisma.variant.create({ data: { ...input, serviceId } });
};

export const updateVariant = async (
  serviceId: string,
  variantId: string,
  input: z.output<typeof v.updateVariantSchema>,
) => {
  const variant = await prisma.variant.findFirst({ where: { id: variantId, serviceId }, select: { id: true } });
  if (!variant) throw new ServiceError("Variant not found", 404);
  return prisma.variant.update({ where: { id: variantId }, data: input });
};

export const discontinueVariant = async (serviceId: string, variantId: string) => {
  const variant = await prisma.variant.findFirst({ where: { id: variantId, serviceId }, select: { id: true } });
  if (!variant) throw new ServiceError("Variant not found", 404);
  return prisma.variant.update({ where: { id: variantId }, data: { status: "DISCONTINUED" } });
};
