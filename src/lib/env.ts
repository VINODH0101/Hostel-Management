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
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = envSchema.safeParse({
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    AUTH_SECRET: process.env.AUTH_SECRET,
    GATEWAY_WEBHOOK_SECRET: process.env.GATEWAY_WEBHOOK_SECRET,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    UPLOAD_DIR: process.env.UPLOAD_DIR,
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

  cachedEnv = parsed.data;
  return cachedEnv;
}
