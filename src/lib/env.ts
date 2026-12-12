import { z } from "zod";
import { createEnv } from "@t3-oss/env-nextjs";

const flag = z
  .enum(["true", "false"])
  .default("true")
  .transform((v) => v === "true");

export const env = createEnv({
  server: {
    STRIPE_RESTRICTED_KEY: z
      .string()
      .regex(/^rk_(test|live)_/)
      .optional(),
    STRIPE_WEBHOOK_SECRET: z.string().startsWith("whsec_").optional(),
    STRIPE_PRICE_ID: z.string().startsWith("price_").optional(),
    STRIPE_PORTAL_CONFIGURATION: z.string().startsWith("bpc_").optional(),
    BILLING_MONTHLY_CHAR_LIMIT: z.coerce.number().int().positive().max(1_000_000_000).default(50_000),
    BILLING_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    GENERATION_ENABLED: flag,
    DATABASE_URL: z.string().min(1),
    APP_URL: z.url(),
    R2_ACCOUNT_ID: z.string().min(1),
    R2_ACCESS_KEY_ID: z.string().min(1),
    R2_SECRET_ACCESS_KEY: z.string().min(1),
    R2_BUCKET_NAME: z.string().min(1),
    CHATTERBOX_API_URL: z.url(),
    CHATTERBOX_API_KEY: z.string().min(1),
  },
  emptyStringAsUndefined: true,
  experimental__runtimeEnv: {},
});

export function billingConfigured() {
  return Boolean(env.STRIPE_PRICE_ID && env.STRIPE_RESTRICTED_KEY && env.STRIPE_WEBHOOK_SECRET);
}

export function assertDeploymentConfig() {
  if (
    !billingConfigured() ||
    !process.env.BILLING_MONTHLY_CHAR_LIMIT ||
    !process.env.CLERK_SECRET_KEY ||
    !process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
  ) {
    throw new Error("请先配置 Stripe、套餐额度和 Clerk 环境变量");
  }
  if (
    env.STRIPE_RESTRICTED_KEY?.startsWith("rk_live_") &&
    (!env.APP_URL.startsWith("https://") || !env.CHATTERBOX_API_URL.startsWith("https://"))
  ) {
    throw new Error("正式收款需要 HTTPS");
  }
}
