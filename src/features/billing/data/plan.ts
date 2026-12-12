import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@/trpc/routers/_app";

export type BillingStatus = inferRouterOutputs<AppRouter>["billing"]["getStatus"];

export function formatMonthlyPrice(price: BillingStatus["price"]) {
  if (!price) return null;
  const formatter = new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: price.currency,
  });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  return `${formatter.format(price.unitAmount / 10 ** digits)} / 月`;
}

export function billingAction(
  plan: Pick<
    BillingStatus,
    "configured" | "billingEnabled" | "canManage" | "hasCustomer" | "hasActiveSubscription" | "status"
  >,
) {
  if (!plan.canManage || !plan.configured || !plan.billingEnabled) return null;
  if (plan.hasActiveSubscription || !["none", "canceled", "incomplete_expired"].includes(plan.status)) {
    return plan.hasCustomer ? "portal" : null;
  }
  return "checkout";
}

export function shouldSyncBilling(result: string, active: boolean, attempt: number) {
  if (result === "success") return !active && attempt < 10;
  return result === "portal" && attempt < 3;
}
