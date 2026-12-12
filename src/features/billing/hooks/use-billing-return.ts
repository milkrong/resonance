"use client";

import { createContext, createElement, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";

import { useTRPC } from "@/trpc/client";
import { shouldSyncBilling } from "../data/plan";

export const BillingSync = createContext(false);
export const BEFORE_BILLING_REDIRECT = "resonance:before-billing";

// Hold the original return reason across navigations within the dashboard.
export function BillingReturnProvider({ children }: { children: React.ReactNode }) {
  const params = useSearchParams();
  const [result, setResult] = useState(() => params.get("billing"));
  const trpc = useTRPC();
  const client = useQueryClient();

  useEffect(() => {
    if (result !== "success" && result !== "cancel" && result !== "portal") return;

    let stopped = false;
    let timer: number | undefined;
    const id = toast.loading("正在同步订阅状态…");
    const refresh = async (attempt: number) => {
      try {
        const plan = await client.fetchQuery({
          ...trpc.billing.getStatus.queryOptions(),
          staleTime: 0,
          retry: false,
        });
        if (stopped) return;
        if (shouldSyncBilling(result, plan.hasActiveSubscription, attempt)) {
          timer = window.setTimeout(() => refresh(attempt + 1), 2000);
          return;
        }
        if (result === "cancel") toast.info("已取消本次结算", { id });
        else if (result === "success" && !plan.hasActiveSubscription) {
          toast.info("订阅尚未生效，请稍后刷新确认，避免重复付款", { id });
        } else {
          toast.success(result === "portal" ? "订阅状态已更新" : "订阅已生效", { id });
        }
      } catch {
        if (stopped) return;
        toast.error("同步订阅状态失败，请刷新后重试", { id });
      }

      stopped = true;
      setResult(null);
      const url = new URL(window.location.href);
      if (url.searchParams.get("billing") !== result) return;
      url.searchParams.delete("billing");
      window.history.replaceState(null, "", url);
    };
    void refresh(1);
    return () => {
      if (!stopped) toast.dismiss(id);
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [result, client, trpc]);

  return createElement(
    BillingSync.Provider,
    { value: result === "success" || result === "portal" },
    children,
  );
}
