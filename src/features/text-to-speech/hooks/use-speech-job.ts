"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { useTRPC } from "@/trpc/client";
import { speechInput, type SpeechInput } from "../data/constants";
import { jobPhase } from "../data/generation";
import { savePending, type PendingSpeech } from "../data/session";

const createErrors: Record<string, string> = {
  GENERATION_DISABLED: "语音生成暂不可用",
  SUBSCRIPTION_REQUIRED: "订阅未生效，请检查团队的订阅状态",
  QUOTA_EXCEEDED: "本期可用字符不足，请缩短文字或等待下个周期",
  RATE_LIMITED: "生成请求过于频繁，请稍后重试",
  REQUEST_CONFLICT: "生成参数已更改，请重新提交",
  NOT_FOUND: "声音已不可用，请重新选择",
};

export function useSpeechJob(scope: string, restored: PendingSpeech | null) {
  const router = useRouter();
  const client = useQueryClient();
  const trpc = useTRPC();
  const [pending, setPending] = useState(restored);
  const jobId = pending?.jobId;
  const handled = useRef<string | null>(null);
  const status = useQuery(
    trpc.generations.getJob.queryOptions(
      { id: jobId ?? "" },
      {
        enabled: Boolean(jobId),
        staleTime: 0,
        retry: 1,
        refetchInterval: ({ state }) => {
          if (state.status === "error" || jobPhase(state.data?.status, true) === "finished")
            return false;
          return 2000;
        },
      },
    ),
  );
  const job = status.data;
  const missing = status.error?.data?.code === "NOT_FOUND";
  const phase = jobPhase(job?.status, Boolean(jobId));
  const active = Boolean(pending && !missing && phase !== "finished");

  const remember = (next: PendingSpeech | null) => {
    setPending(next);
    if (!savePending(scope, next)) toast.warning("浏览器无法暂存任务，刷新后可到历史记录查看结果");
  };

  const create = useMutation(
    trpc.generations.create.mutationOptions({
      onSuccess: ({ jobId }, input) => remember({ input: speechInput.parse(input), jobId }),
      onError: (error) => {
        // A lost response may hide an accepted job. Keep the exact request for a safe retry.
        const code = error.data?.httpStatus;
        if (!code || code >= 500 || code === 408) return;
        remember(null);
        toast.error(
          createErrors[error.message] ??
            createErrors[error.data?.code ?? ""] ??
            "任务提交失败，请检查声音和文字后重试",
        );
      },
      onSettled: () => {
        void client.invalidateQueries({ queryKey: trpc.billing.pathKey() });
      },
    }),
  );

  const cancel = useMutation(
    trpc.generations.cancel.mutationOptions({
      onSuccess: () => {
        void status.refetch();
      },
      onError: () => {
        toast.error("未能取消，请确认最新任务状态");
        void status.refetch();
      },
    }),
  );

  useEffect(() => {
    if (!jobId || (!missing && phase !== "finished") || handled.current === jobId) return;
    handled.current = jobId;
    savePending(scope, null);
    void client.invalidateQueries({ queryKey: trpc.billing.pathKey() });
    if (missing) {
      toast.error("未找到该任务，请查看历史记录");
    } else if (job?.status === "SUCCEEDED" && job.generationId) {
      void client.invalidateQueries({ queryKey: trpc.generations.getAll.pathKey() });
      toast.success("音频生成成功");
      router.push(`/text-to-speech/${job.generationId}`);
    } else if (job?.status === "CANCELED") {
      toast.info("任务已取消，预留字符已释放");
    } else {
      toast.error(job?.error || "生成失败，请重试");
    }
  }, [client, job, jobId, missing, phase, router, scope, trpc]);

  const submit = (values: Omit<SpeechInput, "requestId">) => {
    if (active || create.isPending) return;
    const result = speechInput.safeParse({ ...values, requestId: crypto.randomUUID() });
    if (!result.success) {
      toast.error("请检查文字、声音和生成设置");
      return;
    }
    remember({ input: result.data });
    create.mutate(result.data);
  };

  return {
    active,
    phase,
    submit,
    creating: create.isPending,
    canceling: cancel.isPending,
    attempts: job?.attempts ?? 0,
    statusError: status.isError,
    retry: () => {
      if (jobId) void status.refetch();
      else if (pending && !create.isPending) create.mutate(pending.input);
    },
    dismiss: () => {
      if (jobId || create.isPending) return;
      remember(null);
      toast.info("已停止跟踪。任务可能已提交，请先检查历史记录再重新生成。");
    },
    cancel: () => {
      if (jobId && phase === "queued" && !cancel.isPending) cancel.mutate({ id: jobId });
    },
  };
}
