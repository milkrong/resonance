import { TRPCError } from "@trpc/server";
import { createCheckout, createBillingPortal } from "@/lib/creem";
import { getOrgBilling, isBillingActive } from "@/lib/billing-store";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { createTRPCRouter, orgProcedure } from "../init";

// Pay-as-you-go price used to estimate the current month's spend from recorded
// generations (Creem has no usage metering API like Polar did).
const PRICE_PER_1K_CHARS_CENTS = 30;

export const billingRouter = createTRPCRouter({
  createCheckout: orgProcedure.mutation(async ({ ctx }) => {
    const result = await createCheckout({
      productId: env.CREEM_PRODUCT_ID,
      // Echoed back on the success URL and every webhook so we can map the
      // resulting Creem customer/subscription to this organization.
      requestId: ctx.orgId,
      successUrl: env.APP_URL,
      metadata: { orgId: ctx.orgId },
    });

    if (!result.checkout_url) {
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "创建结算会话失败",
      });
    }

    return { checkoutUrl: result.checkout_url };
  }),

  createPortalSession: orgProcedure.mutation(async ({ ctx }) => {
    const billing = await getOrgBilling(ctx.orgId);

    if (!billing.creemCustomerId) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "NO_CUSTOMER",
      });
    }

    const result = await createBillingPortal(billing.creemCustomerId);

    if (!result.customer_portal_link) {
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "创建客户中心会话失败",
      });
    }

    return { portalUrl: result.customer_portal_link };
  }),

  getStatus: orgProcedure.query(async ({ ctx }) => {
    const billing = await getOrgBilling(ctx.orgId);
    const hasActiveSubscription = isBillingActive(billing);

    // Estimate the current month's usage cost from recorded generations.
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const generations = await prisma.generation.findMany({
      where: { orgId: ctx.orgId, createdAt: { gte: monthStart } },
      select: { text: true },
    });
    const totalChars = generations.reduce((sum, g) => sum + g.text.length, 0);
    const estimatedCostCents = Math.round(
      (totalChars / 1000) * PRICE_PER_1K_CHARS_CENTS
    );

    return {
      hasActiveSubscription,
      customerId: billing.creemCustomerId,
      estimatedCostCents,
    };
  }),
});
