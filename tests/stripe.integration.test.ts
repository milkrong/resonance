import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import Stripe from "stripe";

vi.hoisted(() => {
  process.env.STRIPE_PRICE_ID = "price_local";
  process.env.STRIPE_RESTRICTED_KEY = "rk_test_mock";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_mock";
});
import { prisma } from "@/lib/db";
import { currentPeriod } from "@/lib/billing-store";
import { POST } from "@/app/api/webhooks/stripe/route";
import { processNextEvent, syncSubscription } from "@/lib/stripe-events";
import { startCheckout } from "@/lib/stripe";

const url = process.env.TEST_DATABASE_URL;
if (
  url &&
  (!["localhost", "127.0.0.1"].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith("_test"))
)
  throw new Error("Use a local *_test database");
const stripe = new Stripe("rk_test_mock");
const orgId = "test-" + randomUUID();
const customer = "cus_" + orgId;
const subId = "sub_" + orgId;
const start = Math.floor(Date.now() / 1000) - 60;
const end = start + 3600;
const price = {
  id: "price_local",
  active: true,
  livemode: false,
  unit_amount: 900,
  currency: "usd",
  recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
};
function subscription(status = "active", invoiceStatus = "paid", period = start) {
  return {
    id: subId,
    status,
    customer,
    cancel_at_period_end: true,
    items: {
      data: [{ price, quantity: 1, current_period_start: period, current_period_end: period + 3600 }],
    },
    latest_invoice: {
      id: "in_" + period + orgId,
      customer,
      status: invoiceStatus,
      amount_paid: 900,
      billing_reason: "subscription_cycle",
      parent: { subscription_details: { subscription: subId } },
      lines: {
        data: [
          {
            period: { start: period, end: period + 3600 },
            pricing: { price_details: { price: price.id } },
          },
        ],
      },
    },
  };
}
function mockStripe(sub = subscription()) {
  return {
    subscriptions: { retrieve: vi.fn(async () => sub), list: vi.fn(async () => ({ data: [] })) },
    prices: { retrieve: vi.fn(async () => price) },
    checkout: {
      sessions: {
        create: vi.fn(async () => ({ id: "cs_test", url: "https://checkout.stripe.com/test" })),
        retrieve: vi.fn(async () => ({
          id: "cs_test",
          mode: "subscription",
          line_items: { data: [{ price, quantity: 1 }] },
          status: "open",
          url: "https://checkout.stripe.com/test",
          customer,
        })),
      },
    },
    charges: {
      retrieve: vi.fn(async () => ({
        id: "ch_test",
        customer,
        refunded: true,
        payment_intent: "pi_test",
      })),
    },
    invoicePayments: { list: vi.fn(async () => ({ data: [{ invoice: sub.latest_invoice.id }] })) },
    disputes: { retrieve: vi.fn(async () => ({ charge: "ch_test" })) },
  };
}
async function receive(
  type = "customer.subscription.updated",
  objectId = subId,
  eventId = randomUUID(),
  signature?: string,
  live = false,
) {
  const payload = JSON.stringify({
    id: eventId,
    type,
    livemode: live,
    data: { object: { id: objectId, metadata: { orgId: "other" } } },
  });
  const headers = {
    "stripe-signature":
      signature ?? stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_mock" }),
  };
  return POST(
    new Request("http://localhost/api/webhooks/stripe", { method: "POST", headers, body: payload }),
  );
}

describe.skipIf(!url)("Stripe lifecycle", () => {
  afterAll(async () => {
    await prisma.webhookEvent.deleteMany({ where: { objectId: subId } });
  });
  beforeEach(async () => {
    await prisma.webhookEvent.deleteMany({
      where: { OR: [{ objectId: subId }, { objectId: { startsWith: "test_" + orgId } }] },
    });
    await prisma.usagePeriod.deleteMany({ where: { subscriptionId: subId } });
    await prisma.subscription.deleteMany({ where: { orgId } });
    await prisma.billingAccount.upsert({
      where: { orgId },
      create: { orgId, stripeCustomerId: customer },
      update: { suspended: false, checkoutId: null },
    });
  });
  it("validates raw signatures and mode, durably deduplicates and fetches the actual subscription", async () => {
    expect((await receive(undefined, undefined, undefined, "invalid")).status).toBe(400);
    expect((await receive(undefined, undefined, undefined, undefined, true)).status).toBe(400);
    const id = randomUUID();
    for (let i = 0; i < 2; i++) expect((await receive(undefined, subId, id)).ok).toBe(true);
    expect(await prisma.webhookEvent.count({ where: { id } })).toBe(1);
    expect(await currentPeriod(orgId)).toBeNull();
    const api = mockStripe();
    await processNextEvent(api as unknown as Stripe);
    expect(await currentPeriod(orgId)).toMatchObject({ quota: 50000, end: new Date(end * 1000) });
    expect(await currentPeriod("other")).toBeNull();
    expect(await prisma.webhookEvent.findUnique({ where: { id } })).toMatchObject({
      error: null,
      attempts: 1,
    });
  });
  it("requires a paid matching line and active subscription, preserves usage and separates renewals", async () => {
    const sync = (sub: ReturnType<typeof subscription>) =>
      syncSubscription(mockStripe(sub) as unknown as Stripe, subId);
    await sync(subscription("active", "open"));
    expect(await currentPeriod(orgId)).toBeNull();
    const mismatch = subscription();
    mismatch.latest_invoice.lines.data[0].pricing.price_details.price = "price_other";
    await sync(mismatch);
    expect(await currentPeriod(orgId)).toBeNull();
    await sync(subscription());
    await prisma.usagePeriod.updateMany({ where: { subscriptionId: subId }, data: { used: 88 } });
    await sync(subscription());
    expect(await currentPeriod(orgId)).toMatchObject({ used: 88 });
    await sync(subscription("past_due", "open", end));
    expect(await currentPeriod(orgId)).toBeNull();
    expect(await prisma.usagePeriod.count({ where: { subscriptionId: subId } })).toBe(1);
    await sync(subscription("active", "paid", end));
    expect(await prisma.usagePeriod.count({ where: { subscriptionId: subId } })).toBe(2);
    await sync(subscription("canceled"));
    expect(await currentPeriod(orgId)).toBeNull();
  });
  it("revokes refunds, including when they precede the paid event, and suspends disputed accounts", async () => {
    const api = mockStripe() as unknown as Stripe;
    await receive("charge.refunded", "test_" + orgId);
    await processNextEvent(api);
    await syncSubscription(api, subId);
    expect(await currentPeriod(orgId)).toBeNull();
    await receive("charge.dispute.created", "test_" + orgId);
    await processNextEvent(api);
    expect(await prisma.billingAccount.findUnique({ where: { orgId } })).toMatchObject({
      suspended: true,
    });
  });
  it("preserves cancellation when a customer previously changed to an unsupported price", async () => {
    await syncSubscription(mockStripe() as unknown as Stripe, subId);
    const changed = subscription();
    changed.items.data[0].price = { ...price, id: "price_other" };
    await syncSubscription(mockStripe(changed) as unknown as Stripe, subId);
    expect(await currentPeriod(orgId)).toBeNull();
    changed.status = "canceled";
    await syncSubscription(mockStripe(changed) as unknown as Stripe, subId);
    expect(await prisma.subscription.findUnique({ where: { id: subId } })).toMatchObject({
      status: "canceled",
    });
  });
  it("reuses Checkout across concurrent requests", async () => {
    const api = mockStripe();
    const urls = await Promise.all([
      startCheckout(orgId, api as unknown as Stripe),
      startCheckout(orgId, api as unknown as Stripe),
    ]);
    expect(urls[0]).toEqual(urls[1]);
    expect(api.checkout.sessions.create).toHaveBeenCalledTimes(1);
  });
  it("blocks stale prices and a subscription completed during a retry", async () => {
    const api = mockStripe();
    const client = api as unknown as Stripe;
    await startCheckout(orgId, client);
    const previous = await api.checkout.sessions.retrieve();
    previous.line_items.data[0].price = { ...price, id: "price_expired" };
    api.checkout.sessions.retrieve.mockResolvedValueOnce(previous);
    await expect(startCheckout(orgId, client)).rejects.toThrow();
    const completed = { ...previous, status: "complete", subscription: subId };
    api.checkout.sessions.retrieve.mockResolvedValueOnce(completed);
    await expect(startCheckout(orgId, client)).rejects.toThrow();
    expect(api.checkout.sessions.create).toHaveBeenCalledTimes(1);
  });
  it("retains a failed event for retry and ignores unknown customers", async () => {
    await receive();
    const api = mockStripe();
    api.subscriptions.retrieve.mockRejectedValueOnce(Error("unavailable"));
    await processNextEvent(api as unknown as Stripe);
    const event = await prisma.webhookEvent.findFirstOrThrow({ where: { objectId: subId } });
    expect(event.processedAt).toBeNull();
    expect(event.error).toBeTruthy();
    await syncSubscription(
      mockStripe({ ...subscription(), customer: "unknown" }) as unknown as Stripe,
      subId,
    );
    expect(await currentPeriod(orgId)).toBeNull();
  });
});
