import type { ErrorEvent } from "@sentry/nextjs";

export function telemetry(dsn: string) {
  return {
    dsn,
    sendDefaultPii: false,
    enableLogs: false,
    tracesSampleRate: 0,
    maxBreadcrumbs: 0,
    beforeSend(event: ErrorEvent) {
      // RPC errors, validation details, URLs and SDK contexts may contain private speech or keys.
      delete event.user;
      delete event.request;
      delete event.extra;
      delete event.contexts;
      delete event.breadcrumbs;
      delete event.message;
      for (const exception of event.exception?.values ?? []) {
        exception.value = exception.type ?? "Error";
        for (const frame of exception.stacktrace?.frames ?? []) delete frame.vars;
      }
      return event;
    },
  };
}
