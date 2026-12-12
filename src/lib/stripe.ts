import Stripe from "stripe";
import { TRPCError } from "@trpc/server";
import { lockOrganization } from "./billing-store";
import { prisma } from "./db";
import { billingConfigured, env } from "./env";

let client: Stripe | undefined;
export function stripeClient() {
  if (!env.STRIPE_RESTRICTED_KEY)
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "支付未配置" });
  return (client ??= new Stripe(env.STRIPE_RESTRICTED_KEY, { timeout: 6000, maxNetworkRetries: 1 }));
}

export async function monthlyPrice(api = stripeClient()) {
  const price = await api.prices.retrieve(env.STRIPE_PRICE_ID!);
  if (
    !price.active ||
    !price.unit_amount ||
    price.unit_amount <= 0 ||
    price.recurring?.interval !== "month" ||
    price.recurring.interval_count !== 1 ||
    price.recurring.usage_type !== "licensed" ||
    price.livemode !== env.STRIPE_RESTRICTED_KEY?.startsWith("rk_live_")
  ) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "请配置有效的月订阅价格" });
  }
  return { unitAmount: price.unit_amount, currency: price.currency };
}

function requireBilling() {
  if (!billingConfigured() || !env.BILLING_ENABLED) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "支付暂不可用" });
  }
}

// The previous session ID anchors the next attempt, including after a lost API response.
export async function startCheckout(orgId: string, api = stripeClient()) {
  requireBilling();
  await monthlyPrice(api);
  return prisma.$transaction(
    async (tx) => {
      await lockOrganization(tx, orgId);
      let account = await tx.billingAccount.findUnique({ where: { orgId } });
      if (!account) {
        const customer = await api.customers.create(
          { metadata: { orgId } },
          {
            idempotencyKey: `resonance-customer-${orgId}`,
          },
        );
        account = await tx.billingAccount.create({ data: { orgId, stripeCustomerId: customer.id } });
      }
      if (account.suspended)
        throw new TRPCError({ code: "FORBIDDEN", message: "订阅已暂停，请联系支持" });
      const customer = account.stripeCustomerId;
      const existing = account.checkoutId
        ? await api.checkout.sessions.retrieve(account.checkoutId, { expand: ["line_items"] })
        : null;
      const conflict = () =>
        new TRPCError({ code: "CONFLICT", message: "已有订阅，请前往客户门户管理" });
      if (existing && existing.customer !== customer) throw new TRPCError({ code: "FORBIDDEN" });
      if (existing?.status === "complete") {
        const id =
          typeof existing.subscription === "string" ? existing.subscription : existing.subscription?.id;
        if (
          !id ||
          !["canceled", "incomplete_expired"].includes((await api.subscriptions.retrieve(id)).status)
        ) {
          throw conflict();
        }
      }
      // A customer is dedicated to this team, including any retired prices.
      const subscriptions = await api.subscriptions.list({ customer, status: "all", limit: 100 });
      if (subscriptions.data.some((s) => !["canceled", "incomplete_expired"].includes(s.status)))
        throw conflict();
      if (existing?.status === "open") {
        const item = existing.line_items?.data[0];
        if (
          existing.mode !== "subscription" ||
          !existing.url ||
          existing.line_items?.data.length !== 1 ||
          item?.price?.id !== env.STRIPE_PRICE_ID ||
          item?.quantity !== 1
        ) {
          throw new TRPCError({ code: "CONFLICT", message: "套餐已变更，请等待旧结账会话过期" });
        }
        return { checkoutUrl: existing.url };
      }
      const session = await api.checkout.sessions.create(
        {
          mode: "subscription",
          customer,
          line_items: [{ price: env.STRIPE_PRICE_ID, quantity: 1 }],
          success_url: new URL("/?billing=success", env.APP_URL).href,
          cancel_url: new URL("/?billing=cancel", env.APP_URL).href,
          integration_identifier: "resonance-hosted-dtwleamo",
          adaptive_pricing: { enabled: false },
        },
        { idempotencyKey: `resonance-monthly-${customer}-${account.checkoutId ?? "first"}` },
      );
      if (!session.url) throw new TRPCError({ code: "BAD_GATEWAY", message: "无法打开收银台" });
      await tx.billingAccount.update({ where: { orgId }, data: { checkoutId: session.id } });
      return { checkoutUrl: session.url };
    },
    { timeout: 30_000 },
  );
}

export async function startPortal(orgId: string, api = stripeClient()) {
  requireBilling();
  const account = await prisma.billingAccount.findUnique({ where: { orgId } });
  if (!account) throw new TRPCError({ code: "NOT_FOUND", message: "暂无账单账户" });
  const portal = await api.billingPortal.sessions.create({
    customer: account.stripeCustomerId,
    configuration: env.STRIPE_PORTAL_CONFIGURATION,
    return_url: new URL("/?billing=portal", env.APP_URL).href,
  });
  return { portalUrl: portal.url };
}
