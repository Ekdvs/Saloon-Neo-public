
import { z } from "zod";

const envSchema = z.object({
  // Database
  DATABASE_URL: z.string().url(),

  // Authentication
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),

  // AWS S3
  AWS_REGION: z.string().min(1),
  AWS_ACCESS_KEY_ID: z.string().min(1),
  AWS_SECRET_ACCESS_KEY: z.string().min(1),
  AWS_S3_BUCKET: z.string().min(1),

  S3_PUBLIC_BASE_URL: z.string().url().optional(),
  MEDIA_PUBLIC_BASE_URL: z.string().optional(),

  // PayHere
  PAYHERE_MODE: z.enum(["sandbox", "live"]).default("sandbox"),
  PAYHERE_MERCHANT_ID: z.string(),
  PAYHERE_MERCHANT_SECRET: z.string(),
  PAYHERE_NOTIFY_URL: z.string().url(),

  // Resend
  RESEND_API_KEY: z.string(),
  EMAIL_FROM: z.string(),

  // Admin
  SEED_ADMIN_EMAIL: z.string().email(),
  SEED_ADMIN_PASSWORD: z.string().min(8),

  // Optional configuration
  DATA_ENCRYPTION_KEY: z.string().length(64).optional(),
  CRON_SECRET: z.string().min(32).optional(),
  NEXT_PUBLIC_APP_URL: z.string().url().optional(),
  PAYHERE_CURRENCY: z.string().default("LKR"),
  PAYHERE_APP_ID: z.string().optional(),
  PAYHERE_APP_SECRET: z.string().optional(),
  EMAIL_REPLY_TO: z.string().optional(),
  BUSINESS_TIMEZONE: z.string().default("Asia/Colombo"),
});

export const env = envSchema.parse(process.env);
