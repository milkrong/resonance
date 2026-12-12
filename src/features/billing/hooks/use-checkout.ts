"use client";

import { useContext } from "react";
import { BEFORE_BILLING_REDIRECT, BillingSync } from "./use-billing-return";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import { useTRPC } from "@/trpc/client";
import { billingAction } from "../data/plan";

function redirect(url: string) {
  const allowed = window.dispatchEvent(new Event(BEFORE_BILLING_REDIRECT, { cancelable: true }));
  if (allowed) window.location.assign(url);
  else toast.error("浏览器无法暂存草稿，请复制文字后再跳转");
}

export function useCheckout() {
  const syncing = useContext(BillingSync);
  const trpc = useTRPC();
  const billing = useQuery(
    trpc.billing.getStatus.queryOptions(undefined, {
      refetchInterval: ({ state: { data } }) => {
        if (!data?.configured || !data.hasCustomer) return false;
        return data.reserved > 0 ? 15_000 : 60_000;
      },
    }),
  );
  const { data } = billing;
  const createCheckout = useMutation(
    trpc.billing.createCheckout.mutationOptions({
      onSuccess: ({ checkoutUrl }) => redirect(checkoutUrl),
      onError: () => toast.error("无法打开订阅结算页，请稍后重试"),
    }),
  );
  const createPortal = useMutation(
    trpc.billing.createPortalSession.mutationOptions({
      onSuccess: ({ portalUrl }) => redirect(portalUrl),
      onError: () => toast.error("无法打开订阅管理页，请稍后重试"),
    }),
  );
  const isPending = syncing || createCheckout.isPending || createPortal.isPending;

  const openPortal = () => {
    if (isPending) return;
    if (!data?.canManage || !data.configured || !data.billingEnabled || !data.hasCustomer) {
      toast.error("请联系组织管理员管理订阅");
      return;
    }
    createPortal.mutate();
  };

  const checkout = () => {
    if (isPending) return;
    if (!data || billing.isError) {
      toast.error("无法确认订阅状态，请刷新后重试");
    } else if (!data.canManage) {
      toast.info("请联系组织管理员开通订阅");
    } else if (billingAction(data) === "portal") {
      openPortal();
    } else if (billingAction(data) === "checkout") {
      createCheckout.mutate();
    } else {
      toast.error("订阅服务暂不可用");
    }
  };

  return { checkout, openPortal, isPending, syncing, billing };
}
