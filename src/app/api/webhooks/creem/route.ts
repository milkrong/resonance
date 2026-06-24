import { verifyWebhookSignature } from "@/lib/creem";
import { setOrgBilling, type OrgBilling } from "@/lib/billing-store";

export const runtime = "nodejs";

/**
 * Creem webhook receiver.
 *
 * Keeps each organization's billing state (stored on Clerk org metadata) in
 * sync with Creem. The Clerk org id travels as `request_id` / `metadata.orgId`
 * on the checkout and is echoed back on every subscription event.
 *
 * Configure the endpoint URL and signing secret in the Creem dashboard, and set
 * CREEM_WEBHOOK_SECRET accordingly.
 */

type CreemEvent = {
  eventType?: string;
  object?: Record<string, unknown>;
};

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function extractOrgId(object: Record<string, unknown>): string | null {
  const metadata = (object.metadata ?? {}) as Record<string, unknown>;
  const sub = (object.subscription ?? {}) as Record<string, unknown>;
  const subMetadata = (sub.metadata ?? {}) as Record<string, unknown>;
  return (
    asString(object.request_id) ??
    asString(metadata.orgId) ??
    asString(subMetadata.orgId) ??
    null
  );
}

function extractCustomerId(object: Record<string, unknown>): string | null {
  const customer = object.customer;
  if (typeof customer === "string") return customer;
  if (customer && typeof customer === "object") {
    return asString((customer as Record<string, unknown>).id);
  }
  return null;
}

// Map Creem event types to the status we persist for the org.
const STATUS_BY_EVENT: Record<string, OrgBilling["status"]> = {
  "checkout.completed": "active",
  "subscription.active": "active",
  "subscription.paid": "active",
  "subscription.trialing": "trialing",
  "subscription.paused": "paused",
  "subscription.canceled": "canceled",
  "subscription.expired": "expired",
};

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("creem-signature");

  if (!verifyWebhookSignature(rawBody, signature)) {
    return new Response("Invalid signature", { status: 401 });
  }

  let event: CreemEvent;
  try {
    event = JSON.parse(rawBody) as CreemEvent;
  } catch {
    return new Response("Invalid payload", { status: 400 });
  }

  const eventType = event.eventType ?? "";
  const object = event.object ?? {};
  const status = STATUS_BY_EVENT[eventType];

  // Only act on events that change subscription status.
  if (!status) {
    return new Response("OK", { status: 200 });
  }

  const orgId = extractOrgId(object);
  if (!orgId) {
    // Nothing we can reconcile this event to; acknowledge to avoid retries.
    return new Response("OK", { status: 200 });
  }

  // For checkout.completed the subscription is nested; otherwise it's the object.
  const sub = (object.subscription ?? object) as Record<string, unknown>;

  try {
    await setOrgBilling(orgId, {
      status,
      creemCustomerId: extractCustomerId(object) ?? extractCustomerId(sub),
      creemSubscriptionId: asString(sub.id),
      currentPeriodEnd: asString(sub.current_period_end_date),
    });
  } catch {
    // Surface a 500 so Creem retries delivery.
    return new Response("Failed to persist billing state", { status: 500 });
  }

  return new Response("OK", { status: 200 });
}
