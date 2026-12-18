import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().default("pglite://./.pglite"),
  AUTH_SECRET: z
    .string()
    .min(16)
    .default("dev-hostel-ops-secret-change-in-production-32chars"),
  GATEWAY_WEBHOOK_SECRET: z
    .string()
    .min(12)
    .default("dev-gateway-webhook-secret-change-in-prod"),
  NEXT_PUBLIC_APP_URL: z.string().default("http://localhost:3000"),
  UPLOAD_DIR: z.string().default("./.uploads"),
  UPLOAD_STORAGE: z
    .enum(["auto", "vercel-blob", "s3", "local", "database"])
    .default("auto"),
  BLOB_READ_WRITE_TOKEN: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default("ap-south-1"),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  WHATSAPP_CLOUD_API_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_API_VERSION: z.string().default("v21.0"),
  WHATSAPP_DEFAULT_COUNTRY_CODE: z.string().default("91"),
  WHATSAPP_RENT_TEMPLATE_NAME: z.string().optional(),
  WHATSAPP_NOTICE_TEMPLATE_NAME: z.string().optional(),
  WHATSAPP_TEMPLATE_LANGUAGE: z.string().default("en"),
  WHATSAPP_APP_SECRET: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  PAYMENT_GATEWAY_PROVIDER: z
    .enum(["auto", "sandbox", "razorpay", "upi_direct"])
    .default("auto"),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  MERCHANT_UPI_VPA: z.string().optional(),
  MERCHANT_UPI_NAME: z.string().optional(),
  ENABLE_DEMO_LOGIN: z.enum(["true", "false"]).optional(),
  ANDROID_PACKAGE_NAME: z.string().optional(),
  ANDROID_SHA256_FINGERPRINTS: z.string().optional(),
  ANDROID_APK_URL: z.string().optional(),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv && process.env.NODE_ENV !== "test") return cachedEnv;
  const parsed = envSchema.safeParse({
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    AUTH_SECRET: process.env.AUTH_SECRET,
    GATEWAY_WEBHOOK_SECRET: process.env.GATEWAY_WEBHOOK_SECRET,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    UPLOAD_DIR: process.env.UPLOAD_DIR,
    UPLOAD_STORAGE: process.env.UPLOAD_STORAGE || undefined,
    BLOB_READ_WRITE_TOKEN: process.env.BLOB_READ_WRITE_TOKEN || undefined,
    S3_BUCKET: process.env.S3_BUCKET || undefined,
    S3_REGION: process.env.S3_REGION || undefined,
    S3_ENDPOINT: process.env.S3_ENDPOINT || undefined,
    S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID || undefined,
    S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY || undefined,
    WHATSAPP_CLOUD_API_TOKEN: process.env.WHATSAPP_CLOUD_API_TOKEN || undefined,
    WHATSAPP_PHONE_NUMBER_ID: process.env.WHATSAPP_PHONE_NUMBER_ID || undefined,
    WHATSAPP_WEBHOOK_VERIFY_TOKEN:
      process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || undefined,
    WHATSAPP_API_VERSION: process.env.WHATSAPP_API_VERSION || undefined,
    WHATSAPP_DEFAULT_COUNTRY_CODE:
      process.env.WHATSAPP_DEFAULT_COUNTRY_CODE || undefined,
    WHATSAPP_RENT_TEMPLATE_NAME:
      process.env.WHATSAPP_RENT_TEMPLATE_NAME || undefined,
    WHATSAPP_NOTICE_TEMPLATE_NAME:
      process.env.WHATSAPP_NOTICE_TEMPLATE_NAME || undefined,
    WHATSAPP_TEMPLATE_LANGUAGE:
      process.env.WHATSAPP_TEMPLATE_LANGUAGE || undefined,
    WHATSAPP_APP_SECRET: process.env.WHATSAPP_APP_SECRET || undefined,
    CRON_SECRET: process.env.CRON_SECRET || undefined,
    RESEND_API_KEY: process.env.RESEND_API_KEY || undefined,
    EMAIL_FROM: process.env.EMAIL_FROM || undefined,
    PAYMENT_GATEWAY_PROVIDER:
      process.env.PAYMENT_GATEWAY_PROVIDER || undefined,
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID || undefined,
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET || undefined,
    RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET || undefined,
    MERCHANT_UPI_VPA: process.env.MERCHANT_UPI_VPA || undefined,
    MERCHANT_UPI_NAME: process.env.MERCHANT_UPI_NAME || undefined,
    ENABLE_DEMO_LOGIN: process.env.ENABLE_DEMO_LOGIN || undefined,
    ANDROID_PACKAGE_NAME: process.env.ANDROID_PACKAGE_NAME || undefined,
    ANDROID_SHA256_FINGERPRINTS:
      process.env.ANDROID_SHA256_FINGERPRINTS || undefined,
    ANDROID_APK_URL: process.env.ANDROID_APK_URL || undefined,
  });

  if (!parsed.success) {
    throw new Error(
      `Invalid environment configuration: ${parsed.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ")}`
    );
  }

  if (
    parsed.data.NODE_ENV === "production" &&
    parsed.data.AUTH_SECRET.startsWith("dev-")
  ) {
    throw new Error("Production deployment must set a strong AUTH_SECRET");
  }

  if (process.env.NODE_ENV !== "test") {
    cachedEnv = parsed.data;
  }
  return parsed.data;
}
