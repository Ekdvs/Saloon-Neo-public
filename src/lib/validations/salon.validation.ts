import { z } from "zod";

import { paginationSchema } from "@/lib/validations/pagination.validation";
import { PaymentMethod } from "@/generated/prisma/enums";

const id = z.uuid({ message: "Invalid ID" });
const money = z.number({ message: "Must be a number" }).min(0).max(1_000_000);
const optionalText = (max: number) =>
  z.string().trim().max(max).nullish().transform((v) => v || null);

const serviceCategory = z.enum(["HAIR", "NAILS", "SKIN", "MASSAGE", "MALE", "FEMALE", "WEDDING", "OTHER"]);
const activeInactive = z.enum(["ACTIVE", "INACTIVE"]);
const bool = (def: boolean) => z.enum(["true", "false"]).default(def ? "true" : "false").transform((v) => v === "true");

// ── Services & variants ──
export const serviceListQuery = paginationSchema.extend({
  category: serviceCategory.optional(),
  search: z.string().trim().max(100).optional(),
  includeInactive: bool(false),
});

export const createServiceSchema = z.object({
  name: z.string().trim().min(3).max(150),
  description: optionalText(2000),
  price: money,
  estimatedDuration: z.number().int().min(5).max(600),
  category: serviceCategory,
  status: activeInactive.default("ACTIVE"),
  priorConsultationRequired: z.boolean().default(false),
});
export const updateServiceSchema = createServiceSchema.partial();

export const createVariantSchema = z.object({
  name: z.string().trim().min(2).max(150),
  description: optionalText(1000),
  price: money,
  estimatedDuration: z.number().int().min(5).max(600),
  status: activeInactive.default("ACTIVE"),
});

export const updateVariantSchema = createVariantSchema.partial();

export const serviceMediaPresignSchema = z.object({
  contentType: z.string().trim().min(1),
  size: z.number().int().positive(),
});

export const serviceMediaAttachSchema = z.object({
  variantId: z.string().uuid().optional(), // omit = service-level media
  keys: z
    .array(z.string().regex(/^services\//, "Invalid media key"))
    .min(1)
    .max(10),
});

export const serviceMediaReorderSchema = z.object({
  variantId: z.string().uuid().optional(),
  ids: z.array(z.string().uuid()).min(1).max(10), // media ids in the new order
});

// ── Cart ──
export const cartAddSchema = z.object({
  productId: id,
  quantity: z.number().int().min(1).max(100).default(1),
});
export const cartUpdateSchema = z.object({
  quantity: z.number().int().min(0).max(100),
});
//phoneschema
export const sriLankanPhoneSchema = z
  .string()
  .trim()
  .regex(
    /^(?:07\d{8}|\+947\d{8})$/,
    "Enter a valid Sri Lankan phone number (07******** or +947********)",
  );

// ── Orders ──
export const deliveryStatusEnum = z.enum(["PENDING", "SHIPPED", "DELIVERED", "CANCELLED"]);
export const orderListQuery = paginationSchema.extend({
  deliveryStatus: deliveryStatusEnum.optional(),
});
export const createOrderSchema = z.object({
  note: optionalText(500),

  paymentMethod: z
    .enum([
      "CREDIT_CARD",
      "DEBIT_CARD",
      "BANK_TRANSFER",
      "CASH_ON_DELIVERY",
    ])
    .default("CASH_ON_DELIVERY"),

  customerName: z.string().trim().min(1).max(150),

  addressLine1: z.string().trim().min(1).max(200),

  addressLine2: optionalText(200),

  city: z.string().trim().min(1).max(100),

  postalCode: z.string().trim().min(1).max(20),

  phoneNumber: sriLankanPhoneSchema,
});
export const orderStatusSchema = z.object({ deliveryStatus: deliveryStatusEnum });

export const directCheckoutSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().min(1).max(100),
      }),
    )
    .min(1)
    .max(50),

  customerName: z.string().trim().min(2).max(150),

  addressLine1: z.string().trim().min(1).max(200),

  addressLine2: z.string().trim().max(200).optional(),

  city: z.string().trim().min(1).max(100),

  postalCode: z.string().trim().min(1).max(20),

  phoneNumber: sriLankanPhoneSchema,

  paymentMethod: z.nativeEnum(PaymentMethod),

  note: z.string().trim().max(500).optional(),
});

// ── Payments ──
export const payhereInitSchema = z.object({
  // The Payment row to pay for. Exactly one of orderId / appointmentId is set.
  orderId: id.optional(),
  appointmentId: id.optional(),
  items: z.string().trim().min(1).max(200).default("Salon payment"),
});
export const payAppointmentSchema = z.object({
  // Card -> PayHere init is a separate call; this endpoint records cash/bank.
  method: z.enum(["CASH", "BANK_TRANSFER"]),
  referenceNo: optionalText(120),
});

// ── Appointments ──
export const appointmentStatusEnum = z.enum(["PENDING", "CONFIRMED", "COMPLETED", "CANCELLED", "NO_SHOW"]);
export const appointmentListQuery = paginationSchema.extend({
  status: appointmentStatusEnum.optional(),
  assignedToUserId: id.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
export const createAppointmentSchema = z.object({
  assignedToUserId: id,
  startTime: z.iso.datetime({ message: "startTime must be an ISO datetime" }),
  services: z
    .array(z.object({ serviceId: id, variantId: id.nullish() }))
    .min(1, "At least one service is required")
    .max(10),
  note: optionalText(500),
  // How the customer intends to pay. Card payments are completed later via PayHere.
  paymentMethod: z.enum(["CASH", "BANK_TRANSFER", "CREDIT_CARD", "DEBIT_CARD"]).default("CASH"),
});
export const appointmentStatusSchema = z.object({ status: appointmentStatusEnum });

// ── Reviews ──
const reviewTarget = z.enum(["PLATFORM", "SERVICE", "PRODUCT", "STAFF"]);
export const reviewListQuery = paginationSchema.extend({
  targetType: reviewTarget.optional(),
  status: z.enum(["PENDING", "APPROVED", "REJECTED", "HIDDEN"]).optional(),
});
export const createReviewSchema = z.object({
  targetType: reviewTarget,
  rating: z.number().int().min(1).max(5),
  title: optionalText(150),
  comment: optionalText(2000),
  serviceId: id.nullish(),
  productId: id.nullish(),
  staffId: id.nullish(),
  appointmentId: id.nullish(),
  orderId: id.nullish(),
});
export const moderateReviewSchema = z.object({
  status: z.enum(["PENDING", "APPROVED", "REJECTED", "HIDDEN"]),
  replyText: optionalText(2000),
});

// ── Staff ──
export const createStaffSchema = z.object({
  userId: id,
  designation: z.string().trim().min(2).max(100),
  department: optionalText(100),
  employmentType: z.enum(["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN"]).default("FULL_TIME"),
  joinDate: z.coerce.date(),
  nic: optionalText(20),
  salaryType: z.enum(["MONTHLY", "DAILY", "HOURLY"]).default("MONTHLY"),
  basicSalary: money.default(0),
  hourlyRate: money.nullish(),
  overtimeRate: money.nullish(),
  commissionRate: z.number().min(0).max(100).default(0),
  fixedAllowance: money.default(0),
  shiftId: id.nullish(),
  bio: optionalText(2000),
  specialties: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  isBookable: z.boolean().default(true),
});
export const updateStaffSchema = createStaffSchema.omit({ userId: true }).partial();
export const staffListQuery = paginationSchema.extend({ bookableOnly: bool(false) });

// ── Attendance ──
export const attendanceListQuery = paginationSchema.extend({
  userId: id.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

// ── Leave ──
export const leaveListQuery = paginationSchema.extend({
  status: z.enum(["PENDING", "APPROVED", "REJECTED", "CANCELLED"]).optional(),
});
export const leaveRequestSchema = z
  .object({
    leaveType: z.enum(["ANNUAL", "CASUAL", "SICK", "UNPAID", "MATERNITY", "OTHER"]).default("ANNUAL"),
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
    reason: optionalText(500),
  })
  .refine((d) => d.endDate >= d.startDate, {
    message: "endDate must be on or after startDate",
    path: ["endDate"],
  });
export const leaveDecisionSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED", "CANCELLED"]),
});
