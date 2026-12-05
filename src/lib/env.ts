import { z } from "zod";

const envSchema = z.object({
  /*DATABASE_URL: z.string().url(),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  DATA_ENCRYPTION_KEY: z.string().length(64), // 64 hex chars for AES-256
  CRON_SECRET: z.string().min(32),
  S3_REGION: z.string(),
  S3_BUCKET_NAME: z.string(),
  S3_ACCESS_KEY_ID: z.string(),
  S3_SECRET_ACCESS_KEY: z.string(),
  MEDIA_PUBLIC_BASE_URL: z.string().url(),
  PAYHERE_MODE: z.enum(["sandbox", "live"]).default("sandbox"),
  PAYHERE_MERCHANT_ID: z.string(),
  PAYHERE_MERCHANT_SECRET: z.string(),
  PAYHERE_CURRENCY: z.string().default("LKR"),
  NEXT_PUBLIC_APP_URL: z.string().url(),
  PAYHERE_NOTIFY_URL: z.string().url(),
  PAYHERE_APP_ID: z.string().optional(),
  PAYHERE_APP_SECRET: z.string().optional(),
  RESEND_API_KEY: z.string(),
  EMAIL_FROM: z.string(),
  EMAIL_REPLY_TO: z.string().optional(),
  BUSINESS_TIMEZONE: z.string().default("Asia/Colombo"),
  SEED_ADMIN_EMAIL: z.string().email(),
  SEED_ADMIN_PASSWORD: z.string().min(8),*/
});

export const env = envSchema.parse(process.env);