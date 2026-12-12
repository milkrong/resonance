import { withSentryConfig } from "@sentry/nextjs";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // 20 MiB of audio plus multipart headers. The route enforces the file limit.
  experimental: { proxyClientMaxBodySize: "21mb" },
};

const { SENTRY_ORG: org, SENTRY_PROJECT: project, SENTRY_AUTH_TOKEN: authToken } = process.env;
export default org && project && authToken
  ? withSentryConfig(nextConfig, { org, project, authToken, silent: !process.env.CI })
  : nextConfig;
