"use client";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { UsageHistory } from "./usage-history";
import { useCheckout } from "../hooks/use-checkout";
import { billingAction, formatMonthlyPrice, type BillingStatus } from "../data/plan";

function planStatus(plan: BillingStatus) {
  if (!plan.configured || (!plan.billingEnabled && !plan.hasActiveSubscription))
    return "订阅服务暂不可用";
  if (plan.hasActiveSubscription) return plan.cancelAtPeriodEnd ? "到期不续订" : "已订阅";
  switch (plan.status) {
    case "active":
    case "trialing":
      return "等待付款确认";
    case "past_due":
    case "unpaid":
    case "incomplete":
      return "待付款";
    case "suspended":
    case "paused":
      return "订阅已暂停";
    case "unsupported":
      return "套餐已变更，请检查订阅";
    case "refunded":
      return "已退款，本期额度已停用";
    case "canceled":
      return "订阅已取消";
    default:
      return "未订阅";
  }
}

function PlanDetails({ plan }: { plan: BillingStatus }) {
  const price = formatMonthlyPrice(plan.price);
  const format = (n: number) => n.toLocaleString("zh-CN");
  return (
    <>
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <p className="text-sm font-semibold text-foreground">团队月度订阅</p>
          <p>{planStatus(plan)}</p>
        </div>
        {price && <p className="text-sm font-medium text-foreground">{price}</p>}
      </div>
      {plan.hasActiveSubscription ? (
        <div className="space-y-1 tabular-nums">
          <p className="font-medium text-foreground">
            剩余 {format(plan.remaining)} / {format(plan.quota)} 字符
          </p>
          <progress
            className="block h-1.5 w-full overflow-hidden rounded-full accent-primary"
            max={plan.quota}
            value={plan.used + plan.reserved}
            aria-label="本期已用和预留字符"
          />
          <p>
            已用 {format(plan.used)} · 预留 {format(plan.reserved)}
          </p>
          {plan.periodEnd && (
            <p>
              {plan.cancelAtPeriodEnd ? "到期日" : "本期截止"}{" "}
              {new Date(plan.periodEnd).toLocaleDateString("zh-CN")}
            </p>
          )}
          {!plan.generationEnabled && <p>语音生成暂不可用</p>}
        </div>
      ) : (
        <p>
          每月 {format(plan.quota)} 字符
          <br />
          可试听声音并播放历史音频
        </p>
      )}
      {!plan.canManage && <p>请联系组织管理员管理订阅</p>}
    </>
  );
}

export function UsageContainer() {
  const { billing, checkout, openPortal, isPending, syncing } = useCheckout();
  const { data } = billing;
  const action = data && billingAction(data);

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-background p-3 text-xs leading-relaxed text-muted-foreground group-data-[collapsible=icon]:hidden">
      {billing.isPending ? (
        <p className="flex items-center gap-2">
          <Spinner /> 正在读取订阅…
        </p>
      ) : billing.isError || !data ? (
        <>
          <p role="alert">未能加载订阅信息</p>
          <Button size="sm" variant="outline" onClick={() => billing.refetch()}>
            重试
          </Button>
        </>
      ) : (
        <>
          <PlanDetails plan={data} />
          {action && (
            <Button
              variant="outline"
              size="sm"
              className="text-xs text-foreground"
              disabled={isPending}
              onClick={action === "portal" ? openPortal : checkout}
            >
              {syncing ? (
                "正在同步订阅…"
              ) : isPending ? (
                <>
                  <Spinner /> 正在跳转…
                </>
              ) : action === "portal" ? (
                "管理订阅"
              ) : (
                "开通月度订阅"
              )}
            </Button>
          )}
          {data.hasCustomer && (
            <div className="flex justify-center gap-4">
              <UsageHistory />
              {action === "checkout" && (
                <Button size="xs" variant="link" disabled={isPending} onClick={openPortal}>
                  查看账单
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
