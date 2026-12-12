import { prisma } from "@/lib/db";
import { billingConfigured, env } from "@/lib/env";
import { stripeClient } from "@/lib/stripe";

export const runtime = "nodejs";

const supported = new Set<string>([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
  "charge.refunded",
  "charge.dispute.created",
  "radar.early_fraud_warning.created",
]);

export async function POST(request: Request) {
  if (!billingConfigured()) return new Response("Billing unavailable", { status: 503 });
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("Missing signature", { status: 400 });
  let event;
  try {
    const raw = Buffer.from(await request.arrayBuffer());
    event = stripeClient().webhooks.constructEvent(raw, signature, env.STRIPE_WEBHOOK_SECRET!);
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }
  if (event.livemode !== env.STRIPE_RESTRICTED_KEY!.startsWith("rk_live_")) {
    return new Response("Wrong environment", { status: 400 });
  }
  if (!supported.has(event.type)) return new Response(null, { status: 204 });
  const object = event.data.object;
  if (!event.id || !("id" in object) || !object.id)
    return new Response("Invalid event", { status: 400 });
  // Never persist the payload. Workers retrieve canonical Stripe objects by ID.
  try {
    await prisma.webhookEvent.createMany({
      data: [{ id: event.id, type: event.type, objectId: object.id }],
      skipDuplicates: true,
    });
  } catch {
    return new Response("Please retry", { status: 503 });
  }
  return new Response(null, { status: 200 });
}
