import * as Sentry from "@sentry/nextjs";
import { telemetry } from "./src/lib/telemetry";

if (process.env.SENTRY_DSN) Sentry.init(telemetry(process.env.SENTRY_DSN));
