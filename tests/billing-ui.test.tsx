import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createTRPCClient } from "@trpc/client";
import { createTRPCOptionsProxy } from "@trpc/tanstack-react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import type { BillingStatus } from "@/features/billing/data/plan";
import { UsageContainer } from "@/features/billing/components/usage-container";
import { TRPCProvider } from "@/trpc/client";
import type { AppRouter } from "@/trpc/routers/_app";

function renderPlan(overrides: Partial<BillingStatus>) {
  const queryClient = new QueryClient();
  const client = createTRPCClient<AppRouter>({ links: [] });
  const trpc = createTRPCOptionsProxy<AppRouter>({ client, queryClient });
  queryClient.setQueryData(trpc.billing.getStatus.queryKey(), {
    canManage: true,
    configured: true,
    billingEnabled: true,
    generationEnabled: true,
    hasActiveSubscription: true,
    hasCustomer: true,
    status: "active",
    quota: 50000,
    used: 1000,
    reserved: 200,
    remaining: 48800,
    price: { unitAmount: 2499, currency: "usd" },
    periodEnd: null,
    cancelAtPeriodEnd: false,
    ...overrides,
  });
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={client} queryClient={queryClient}>
        <UsageContainer />
      </TRPCProvider>
    </QueryClientProvider>,
  );
}

test("the plan shows subscription price, usage after reservations, and a usage history control", () => {
  const html = renderPlan({});
  expect(html).toContain("24.99");
  expect(html).toContain("48,800");
  expect(html).toContain("预留 200");
  expect(html).toContain("用量明细");
  expect(html).toContain("管理订阅");
  expect(html).not.toContain("开通月度订阅");
});

test("members without a subscription have no checkout or portal control", () => {
  const html = renderPlan({ canManage: false, hasActiveSubscription: false, status: "none" });
  expect(html).toContain("组织管理员");
  expect(html).toContain("试听");
  expect(html).not.toContain("开通月度订阅");
  expect(html).not.toContain("查看账单");
});

test("a suspended account can resolve payment but cannot initiate a duplicate subscription", () => {
  const html = renderPlan({ hasActiveSubscription: false, status: "suspended" });
  expect(html).toContain("管理订阅");
  expect(html).not.toContain("开通月度订阅");
});

test("refunded periods explain why the subscription no longer grants quota", () => {
  const html = renderPlan({ hasActiveSubscription: false, status: "refunded" });
  expect(html).toContain("已退款");
  expect(html).toContain("管理订阅");
  expect(html).not.toContain("开通月度订阅");
});
