import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL || "postgresql://localhost:1/disabled",
      APP_URL: "http://localhost:3000",
      R2_ACCOUNT_ID: "local",
      R2_ACCESS_KEY_ID: "example",
      R2_SECRET_ACCESS_KEY: "example",
      R2_BUCKET_NAME: "test",
      CHATTERBOX_API_URL: "http://localhost:1",
      CHATTERBOX_API_KEY: "example",
      STRIPE_RESTRICTED_KEY: "",
      STRIPE_WEBHOOK_SECRET: "",
      STRIPE_PRICE_ID: "",
      BILLING_ENABLED: "true",
      GENERATION_ENABLED: "true",
      BILLING_MONTHLY_CHAR_LIMIT: "50000",
      SKIP_ENV_VALIDATION: "",
    },
  },
});
