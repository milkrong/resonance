import type Stripe from "stripe";
import type { WebhookEvent } from "@/generated/prisma/client";
import { lockOrganization } from "./billing-store";
import { prisma } from "./db";
import { env } from "./env";
import { stripeClient } from "./stripe";

function idOf(value: string | { id: string } | null | undefined) {
  return typeof value === "string" ? value : value?.id;
}
const timestamp = (seconds: number) => new Date(seconds * 1000);

function paidInvoice(sub: Stripe.Subscription, item: Stripe.SubscriptionItem) {
  const invoice = sub.latest_invoice;
  if (
    !invoice ||
    typeof invoice === "string" ||
    invoice.status !== "paid" ||
    invoice.amount_paid <= 0 ||
    idOf(invoice.customer) !== idOf(sub.customer) ||
    idOf(invoice.parent?.subscription_details?.subscription) !== sub.id ||
    !["subscription_create", "subscription_cycle"].includes(invoice.billing_reason ?? "")
  )
    return null;

  return invoice.lines.data.some(
    (line) =>
      idOf(line.pricing?.price_details?.price) === env.STRIPE_PRICE_ID &&
      line.period.start === item.current_period_start &&
      line.period.end === item.current_period_end,
  )
    ? invoice
    : null;
}

export async function syncSubscription(api: Stripe, id: string, customerId?: string) {
  const customer = customerId ?? idOf((await api.subscriptions.retrieve(id)).customer);
  if (!customer) return;
  const account = await prisma.billingAccount.findUnique({ where: { stripeCustomerId: customer } });
  if (!account) return;
  const { orgId } = account;
  await prisma.$transaction(
    async (tx) => {
      await lockOrganization(tx, orgId);
      // Fetch after taking the lock. Late notifications cannot overwrite newer state.
      const sub = await api.subscriptions.retrieve(id, { expand: ["latest_invoice"] });
      if (idOf(sub.customer) !== customer) throw new Error("Stripe customer mismatch");
      const item = sub.items.data[0];
      if (
        !item ||
        sub.items.data.length !== 1 ||
        item.price.id !== env.STRIPE_PRICE_ID ||
        item.quantity !== 1
      ) {
        const status = ["canceled", "incomplete_expired"].includes(sub.status)
          ? sub.status
          : "unsupported";
        await tx.subscription.updateMany({ where: { id, orgId }, data: { status } });
        return;
      }
      const start = timestamp(item.current_period_start);
      const end = timestamp(item.current_period_end);
      const data = {
        priceId: item.price.id,
        status: sub.status,
        periodStart: start,
        periodEnd: end,
        cancelAtPeriodEnd: sub.cancel_at_period_end,
      };
      await tx.subscription.upsert({
        where: { id, orgId },
        create: { id, orgId, ...data },
        update: data,
      });
      const invoice = paidInvoice(sub, item);
      if (!invoice || sub.status !== "active" || !invoice.id) return;
      const refunded = await tx.webhookEvent.findFirst({
        where: { invoiceId: invoice.id, type: "charge.refunded" },
        select: { id: true },
      });
      await tx.usagePeriod.upsert({
        where: { subscriptionId_start: { subscriptionId: id, start } },
        create: {
          subscriptionId: id,
          start,
          end,
          invoiceId: invoice.id,
          quota: env.BILLING_MONTHLY_CHAR_LIMIT,
          revoked: Boolean(refunded),
        },
        // A duplicate payment must never refill the period or undo a refund.
        update: {},
      });
    },
    { timeout: 20_000 },
  );
}

async function handleCharge(api: Stripe, event: WebhookEvent) {
  let chargeId: string | undefined = event.objectId;
  if (event.type === "charge.dispute.created") {
    chargeId = idOf((await api.disputes.retrieve(event.objectId)).charge);
  } else if (event.type === "radar.early_fraud_warning.created") {
    chargeId = idOf((await api.radar.earlyFraudWarnings.retrieve(event.objectId)).charge);
  }
  if (!chargeId) throw new Error("Missing charge");
  const charge = await api.charges.retrieve(chargeId);
  const customer = idOf(charge.customer);
  if (!customer) return;
  const account = await prisma.billingAccount.findUnique({ where: { stripeCustomerId: customer } });
  if (!account) return;
  const { orgId } = account;
  if (event.type !== "charge.refunded") {
    if (event.type === "charge.dispute.created") {
      await prisma.$transaction(async (tx) => {
        await lockOrganization(tx, orgId);
        await tx.billingAccount.update({ where: { orgId }, data: { suspended: true } });
      });
    }
    console.error("Stripe risk alert", event.type, event.id);
    return;
  }
  if (!charge.refunded) return; // Partial refunds do not revoke the entire period.
  const intent = idOf(charge.payment_intent);
  if (!intent) throw new Error("Missing payment intent");
  const payments = await api.invoicePayments.list({
    payment: { type: "payment_intent", payment_intent: intent },
    limit: 100,
  });
  const invoiceId = idOf(payments.data[0]?.invoice);
  if (!invoiceId) throw new Error("Missing invoice payment");
  await prisma.$transaction(async (tx) => {
    await lockOrganization(tx, orgId);
    await tx.webhookEvent.update({ where: { id: event.id }, data: { invoiceId } });
    await tx.usagePeriod.updateMany({
      where: { invoiceId, subscription: { orgId } },
      data: { revoked: true },
    });
  });
}

async function processEvent(api: Stripe, event: WebhookEvent) {
  const { type, objectId } = event;
  if (type.startsWith("customer.subscription.")) return syncSubscription(api, objectId);
  if (type.startsWith("invoice.")) {
    const invoice = await api.invoices.retrieve(objectId);
    const id = idOf(invoice.parent?.subscription_details?.subscription);
    if (id) await syncSubscription(api, id, idOf(invoice.customer));
  } else if (type.startsWith("checkout.session.")) {
    const session = await api.checkout.sessions.retrieve(objectId);
    const id = idOf(session.subscription);
    if (id) await syncSubscription(api, id, idOf(session.customer));
  } else {
    await handleCharge(api, event);
  }
}

export async function processNextEvent(api = stripeClient()) {
  const now = new Date();
  const event = await prisma.webhookEvent.findFirst({
    where: { processedAt: null, availableAt: { lte: now } },
    orderBy: { availableAt: "asc" },
  });
  if (!event) return false;
  const { id, attempts } = event;
  const lease = await prisma.webhookEvent.updateMany({
    where: { id, attempts, processedAt: null, availableAt: { lte: now } },
    data: { attempts: { increment: 1 }, availableAt: new Date(Date.now() + 120_000) },
  });
  if (!lease.count) return false;
  const where = { id, attempts: attempts + 1 };
  try {
    await processEvent(api, event);
    await prisma.webhookEvent.updateMany({ where, data: { processedAt: new Date(), error: null } });
  } catch {
    console.error("Stripe event retry", event.type, id, attempts + 1);
    const delay = Math.min(3600, 5 * 2 ** attempts) * 1000;
    await prisma.webhookEvent.updateMany({
      where,
      data: {
        error: "SYNC_FAILED",
        availableAt: new Date(Date.now() + delay),
      },
    });
  }
  return true;
}

export async function reconcileNextAccount(api = stripeClient()) {
  const now = Date.now();
  const account = await prisma.billingAccount.findFirst({
    where: { lastReconciledAt: { lt: new Date(now - 86_400_000) } },
    orderBy: { lastReconciledAt: "asc" },
    include: { subscriptions: { where: { status: { notIn: ["canceled", "incomplete_expired"] } } } },
  });
  if (!account) return false;
  const { orgId, stripeCustomerId: customer, lastReconciledAt } = account;
  const lease = await prisma.billingAccount.updateMany({
    where: { orgId, lastReconciledAt },
    data: { lastReconciledAt: new Date(now - 86_400_000 + 600_000) },
  });
  if (!lease.count) return false;
  const subscriptions = await api.subscriptions.list({
    customer,
    status: "all",
    price: env.STRIPE_PRICE_ID,
    limit: 10,
  });
  const ids = new Set([
    ...subscriptions.data.map((s) => s.id),
    ...account.subscriptions.map((s) => s.id),
  ]);
  for (const id of ids) await syncSubscription(api, id, customer);
  await prisma.billingAccount.update({ where: { orgId }, data: { lastReconciledAt: new Date() } });
  return true;
}
