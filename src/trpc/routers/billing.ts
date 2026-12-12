import { z } from "zod";
import { currentPeriod } from "@/lib/billing-store";
import { prisma } from "@/lib/db";
import { billingConfigured, env } from "@/lib/env";
import { monthlyPrice, startCheckout, startPortal } from "@/lib/stripe";
import { adminProcedure, createTRPCRouter, orgProcedure } from "../init";

let cachedPrice: { expires: number; value: ReturnType<typeof monthlyPrice> } | undefined;
function displayPrice() {
  if (!cachedPrice || cachedPrice.expires < Date.now()) {
    const value = monthlyPrice();
    cachedPrice = { expires: Date.now() + 300_000, value };
    value.catch(() => {
      cachedPrice = undefined;
    });
  }
  return cachedPrice.value.catch(() => null);
}

export const billingRouter = createTRPCRouter({
  createCheckout: adminProcedure.mutation(({ ctx }) => startCheckout(ctx.orgId)),
  createPortalSession: adminProcedure.mutation(({ ctx }) => startPortal(ctx.orgId)),
  getStatus: orgProcedure.query(async ({ ctx: { orgId, canManage } }) => {
    const configured = billingConfigured();
    const now = new Date();
    const [account, period, price] = await Promise.all([
      configured
        ? prisma.billingAccount.findUnique({
            where: { orgId },
            include: {
              subscriptions: {
                orderBy: { periodEnd: "desc" },
                include: {
                  periods: {
                    where: { start: { lte: now }, end: { gt: now }, revoked: true },
                    select: { id: true },
                    take: 1,
                  },
                },
              },
            },
          })
        : null,
      currentPeriod(orgId),
      configured ? displayPrice() : null,
    ]);
    const subscriptions = account?.subscriptions ?? [];
    const sub =
      subscriptions.find((s) => s.id === period?.subscriptionId) ??
      subscriptions.find((s) => !["canceled", "incomplete_expired"].includes(s.status)) ??
      subscriptions.at(0);
    const status = account?.suspended
      ? "suspended"
      : sub?.status === "active" && sub.periods.length && !period
        ? "refunded"
        : sub?.status === "active" && sub.priceId !== env.STRIPE_PRICE_ID
          ? "unsupported"
          : (sub?.status ?? "none");
    const quota = period?.quota ?? env.BILLING_MONTHLY_CHAR_LIMIT;
    const used = period?.used ?? 0;
    const reserved = period?.reserved ?? 0;
    return {
      canManage,
      configured,
      price,
      billingEnabled: env.BILLING_ENABLED,
      generationEnabled: env.GENERATION_ENABLED,
      hasActiveSubscription: Boolean(period),
      hasCustomer: Boolean(account),
      status,
      periodEnd: period?.end ?? sub?.periodEnd ?? null,
      cancelAtPeriodEnd: sub?.cancelAtPeriodEnd ?? false,
      quota,
      used,
      reserved,
      remaining: period ? quota - used - reserved : 0,
    };
  }),
  getUsageHistory: orgProcedure
    .input(z.object({ cursor: z.string().max(128).optional() }).default({}))
    .query(async ({ ctx: { orgId }, input: { cursor } }) => {
      const items = await prisma.usageRecord.findMany({
        where: { orgId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 21,
        ...(cursor ? { cursor: { id: cursor, orgId }, skip: 1 } : {}),
        select: {
          id: true,
          chars: true,
          createdAt: true,
          state: true,
          period: { select: { start: true, end: true } },
          job: { select: { id: true, generationId: true, status: true } },
        },
      });
      return { items: items.slice(0, 20), nextCursor: items.length > 20 ? items[19].id : undefined };
    }),
});
