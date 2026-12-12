import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@/trpc/routers/_app";
import { billingAction, type BillingStatus } from "@/features/billing/data/plan";
import { countChars, TEXT_MAX_LENGTH } from "./constants";

export function generationGate(plan: BillingStatus, text: string, hasVoice: boolean) {
  const count = countChars(text);
  if (!plan.configured || (!plan.billingEnabled && !plan.hasActiveSubscription)) {
    return { action: null, message: "订阅服务暂不可用，可试听声音或播放历史音频" };
  }
  if (!plan.hasActiveSubscription) {
    return {
      action: billingAction(plan),
      message:
        plan.status === "refunded"
          ? "本期已退款，额度已停用"
          : plan.canManage
            ? "订阅生效后可生成语音"
            : "请联系组织管理员开通订阅",
    };
  }
  if (!plan.generationEnabled) return { action: null, message: "语音生成暂不可用" };
  if (!hasVoice) return { action: null, message: "请选择可用的声音" };
  if (count > TEXT_MAX_LENGTH) return { action: null, message: "文本超过单次生成上限" };
  const remaining = plan.remaining.toLocaleString("zh-CN");
  if (count > plan.remaining || !plan.remaining) {
    return { action: null, message: `本期额度不足，剩余 ${remaining} 个字符` };
  }
  return { action: count ? "generate" : null, message: `本期剩余 ${remaining} 个字符` };
}

type JobStatus = inferRouterOutputs<AppRouter>["generations"]["getJob"]["status"];

export function jobPhase(status: JobStatus | undefined, hasJobId: boolean) {
  if (!hasJobId) return "retry";
  if (!status) return "checking";
  if (status === "PENDING") return "queued";
  if (status === "PROCESSING") return "running";
  return "finished";
}
