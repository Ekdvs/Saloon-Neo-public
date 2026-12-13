import type { z } from "zod";

import prisma from "@/lib/prisma";
import { ServiceError } from "@/lib/service-error";
import { pageMeta, skipTake } from "@/lib/pagination";
import * as v from "@/lib/validations/salon.validation";
import {
  createPresignedUpload,
  createPresignedDownload,
  headMedia,
  deleteManyFromS3,
  isValidMediaKey,
} from "@/lib/s3";
import { MAX_FILES, MIME_EXTENSIONS, getSizeLimit, getMediaTypeFromKey } from "@/lib/product-media";

// ─────────────────────── helpers ───────────────────────

const ensureService = async (id: string) => {
  const exists = await prisma.service.findUnique({ where: { id }, select: { id: true } });
  if (!exists) throw new ServiceError("Service not found", 404);
};

const mediaInclude = { orderBy: { sortOrder: "asc" as const } };

// DB stores the S3 key in `url`; responses swap it for a temporary signed URL
// and expose the original value as `key`.
const signMedia = async <T extends { url: string }>(items: T[]) =>
  Promise.all(
    items.map(async (m) => {
      if (!isValidMediaKey(m.url)) return { ...m, key: m.url }; // legacy / external URL, leave as is
      return { ...m, key: m.url, url: (await createPresignedDownload(m.url)).url };
    }),
  );

const signServiceMedia = async <
  S extends {
    media: { url: string }[];
    variants?: { media?: { url: string }[] }[];
  },
>(
  service: S,
) => ({
  ...service,
  media: await signMedia(service.media),
  ...(service.variants && {
    variants: await Promise.all(
      service.variants.map(async (variant) => ({
        ...variant,
        media: await signMedia(variant.media ?? []),
      })),
    ),
  }),
});

// ─────────────────────── services ───────────────────────

export const listServices = async (q: z.output<typeof v.serviceListQuery>, canSeeInactive: boolean) => {
  const where = {
    ...(q.category && { category: q.category }),
    ...(q.search && { name: { contains: q.search, mode: "insensitive" as const } }),
    ...(canSeeInactive && q.includeInactive ? {} : { status: "ACTIVE" as const }),
  };

  const [rows, total] = await prisma.$transaction([
    prisma.service.findMany({
      where,
      ...skipTake(q.page, q.limit),
      orderBy: { name: "asc" },
      include: {
        variants: {
          where: canSeeInactive ? {} : { status: "ACTIVE" },
          orderBy: { price: "asc" },
          include: { media: mediaInclude },
        },
        media: mediaInclude,
      },
    }),
    prisma.service.count({ where }),
  ]);

  const items = await Promise.all(rows.map(signServiceMedia));
  return { items, pagination: pageMeta(q.page, q.limit, total) };
};

export const getService = async (id: string, canSeeInactive: boolean) => {
  const service = await prisma.service.findUnique({
    where: { id },
    include: {
      variants: {
        where: canSeeInactive ? {} : { status: "ACTIVE" },
        orderBy: { price: "asc" },
        include: { media: mediaInclude },
      },
      media: mediaInclude,
    },
  });
  if (!service || (!canSeeInactive && service.status !== "ACTIVE")) {
    throw new ServiceError("Service not found", 404);
  }
  return signServiceMedia(service);
};

export const createService = (input: z.output<typeof v.createServiceSchema>) =>
  prisma.service.create({ data: input });

export const updateService = async (id: string, input: z.output<typeof v.updateServiceSchema>) => {
  await ensureService(id);
  return prisma.service.update({ where: { id }, data: input });
};

// Soft delete: appointments keep their snapshots, so the row is never removed.
// Media is kept too, so the service can be re-activated later.
export const discontinueService = async (id: string) => {
  await ensureService(id);
  return prisma.service.update({ where: { id }, data: { status: "DISCONTINUED" } });
};

// ─────────────────────── variants ───────────────────────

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

// ─────────────────────── media ───────────────────────

// Step 1: validate type/size and hand out a presigned PUT url.
export const createServiceMediaUpload = async (
  serviceId: string,
  input: z.output<typeof v.serviceMediaPresignSchema>,
) => {
  await ensureService(serviceId);

  const info = MIME_EXTENSIONS[input.contentType];
  if (!info) throw new ServiceError("Unsupported file type", 400);
  if (input.size > getSizeLimit(info.type)) {
    throw new ServiceError(`File too large for ${info.type.toLowerCase()}`, 400);
  }
  return createPresignedUpload(input.contentType, "services");
};

// Media belongs to either the service OR one of its variants, never both.
const resolveMediaTarget = async (serviceId: string, variantId?: string) => {
  await ensureService(serviceId);

  if (!variantId) {
    return { where: { serviceId }, data: { serviceId, variantId: null as string | null } };
  }

  const variant = await prisma.variant.findFirst({
    where: { id: variantId, serviceId },
    select: { id: true },
  });
  if (!variant) throw new ServiceError("Variant not found", 404);

  return { where: { variantId }, data: { serviceId: null as string | null, variantId } };
};

// Step 3: confirm uploaded files, verify them in S3, save to DB.
export const attachServiceMedia = async (
  serviceId: string,
  input: z.output<typeof v.serviceMediaAttachSchema>,
) => {
  const target = await resolveMediaTarget(serviceId, input.variantId);
  const keys = [...new Set(input.keys)];

  if (keys.some((k) => !isValidMediaKey(k, "services"))) {
    throw new ServiceError("Invalid media key", 400);
  }

  const [count, last, already] = await Promise.all([
    prisma.media.count({ where: target.where }),
    prisma.media.findFirst({
      where: target.where,
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    }),
    prisma.media.count({ where: { url: { in: keys } } }),
  ]);

  if (already > 0) throw new ServiceError("Media already attached", 409);
  if (count + keys.length > MAX_FILES) {
    throw new ServiceError(`A maximum of ${MAX_FILES} files is allowed`, 400);
  }

  // Verify every file exists in S3 and respects the size limit.
  const checked = await Promise.all(
    keys.map(async (key) => {
      const type = getMediaTypeFromKey(key);
      const head = await headMedia(key);
      const ok = !!type && !!head && head.size > 0 && head.size <= getSizeLimit(type);
      return { key, type, ok };
    }),
  );

  const rejected = checked.filter((c) => !c.ok).map((c) => c.key);
  if (rejected.length) {
    await deleteManyFromS3(rejected); // don't leave orphans in the bucket
    throw new ServiceError("One or more files were not uploaded or are too large", 400);
  }

  const start = (last?.sortOrder ?? -1) + 1;
  await prisma.media.createMany({
    data: checked.map((f, i) => ({
      url: f.key,
      type: f.type!,
      sortOrder: start + i,
      ...target.data,
    })),
  });

  const created = await prisma.media.findMany({
    where: { url: { in: keys } },
    orderBy: { sortOrder: "asc" },
  });
  return signMedia(created);
};

export const reorderServiceMedia = async (
  serviceId: string,
  input: z.output<typeof v.serviceMediaReorderSchema>,
) => {
  const target = await resolveMediaTarget(serviceId, input.variantId);

  const ids = [...new Set(input.ids)];
  if (ids.length !== input.ids.length) throw new ServiceError("Duplicate media ids", 400);

  const owned = await prisma.media.count({ where: { ...target.where, id: { in: ids } } });
  if (owned !== ids.length) throw new ServiceError("Media not found", 404);

  await prisma.$transaction(
    ids.map((id, index) => prisma.media.update({ where: { id }, data: { sortOrder: index } })),
  );

  const items = await prisma.media.findMany({ where: target.where, orderBy: { sortOrder: "asc" } });
  return signMedia(items);
};

export const deleteServiceMedia = async (serviceId: string, mediaId: string) => {
  const media = await prisma.media.findFirst({
    where: { id: mediaId, OR: [{ serviceId }, { variant: { serviceId } }] },
  });
  if (!media) throw new ServiceError("Media not found", 404);

  await prisma.media.delete({ where: { id: mediaId } });
  if (isValidMediaKey(media.url)) {
    await deleteManyFromS3([media.url]); // best effort; DB row is already gone
  }
  return { id: mediaId };
};