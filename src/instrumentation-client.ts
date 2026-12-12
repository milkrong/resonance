import * as Sentry from "@sentry/nextjs";
import { telemetry } from "./lib/telemetry";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) Sentry.init(telemetry(dsn));
