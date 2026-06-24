import "server-only";
import crypto from "crypto";
import { env } from "./env";

/**
 * Creem (Merchant of Record) API client.
 *
 * Replaces the previous Polar integration. Creem identifies customers by its
 * own `customer_id` / email (there is no external-id lookup) and has no usage
 * metering API, so subscription state is persisted on the Clerk organization
 * via `@/lib/billing-store` and kept in sync through the Creem webhook.
 *
 * Docs: https://docs.creem.io
 */

const BASE_URL =
  env.CREEM_SERVER === "production"
    ? "https://api.creem.io"
    : "https://test-api.creem.io";

type CreemFetchOptions = {
  method?: "GET" | "POST";
  body?: Record<string, unknown>;
  query?: Record<string, string | undefined>;
};

async function creemFetch<T>(
  path: string,
  { method = "GET", body, query }: CreemFetchOptions = {}
): Promise<T> {
  const url = new URL(`${BASE_URL}${path}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, value);
    }
  }

  const response = await fetch(url, {
    method,
    headers: {
      "x-api-key": env.CREEM_API_KEY,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    // Billing calls must never be cached.
    cache: "no-store",
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Creem API error ${response.status} on ${path}: ${detail || response.statusText}`
    );
  }

  return (await response.json()) as T;
}

export type CreemCheckout = {
  id: string;
  checkout_url: string;
};

export type CreemSubscription = {
  id: string;
  status:
    | "active"
    | "trialing"
    | "canceled"
    | "expired"
    | "paused"
    | "unpaid"
    | "incomplete";
  customer: string | { id: string };
  current_period_end_date?: string;
};

/**
 * Create a hosted checkout session. `requestId` is echoed back on the success
 * URL and on every webhook, so we pass the Clerk organization id to reconcile
 * the resulting customer/subscription with the org.
 */
export async function createCheckout(params: {
  productId: string;
  requestId: string;
  successUrl?: string;
  metadata?: Record<string, unknown>;
}): Promise<CreemCheckout> {
  return creemFetch<CreemCheckout>("/v1/checkouts", {
    method: "POST",
    body: {
      product_id: params.productId,
      request_id: params.requestId,
      success_url: params.successUrl,
      metadata: params.metadata,
    },
  });
}

/** Generate a self-service customer portal link for an existing Creem customer. */
export async function createBillingPortal(
  customerId: string
): Promise<{ customer_portal_link: string }> {
  return creemFetch<{ customer_portal_link: string }>("/v1/customers/billing", {
    method: "POST",
    body: { customer_id: customerId },
  });
}

/** Retrieve a subscription by id (used to refresh status on demand). */
export async function getSubscription(
  subscriptionId: string
): Promise<CreemSubscription> {
  return creemFetch<CreemSubscription>("/v1/subscriptions", {
    query: { subscription_id: subscriptionId },
  });
}

/**
 * Verify a Creem webhook signature (HMAC-SHA256 of the raw body using the
 * webhook secret). Uses a constant-time comparison.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signature: string | null
): boolean {
  if (!signature) return false;
  const computed = crypto
    .createHmac("sha256", env.CREEM_WEBHOOK_SECRET)
    .update(rawBody)
    .digest("hex");
  try {
    return crypto.timingSafeEqual(
      Buffer.from(computed),
      Buffer.from(signature)
    );
  } catch {
    return false;
  }
}
