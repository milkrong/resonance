"use client";

import { useStore } from "@tanstack/react-form";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useCheckout } from "@/features/billing/hooks/use-checkout";
import { useTypedAppFormContext } from "@/hooks/use-app-form";
import { useTTSVoices } from "../contexts/tts-voices-context";
import { generationGate } from "../data/generation";
import { ttsFormOptions, useCurrentJob } from "./text-to-speech-form";

function JobStatus() {
  const job = useCurrentJob();
  if (!job.creating && (job.phase === "retry" || job.statusError)) {
    return (
      <>
        <span role="alert">{job.statusError ? "无法读取任务状态" : "尚未确认提交结果"}</span>
        <Button size="sm" onClick={job.retry}>
          {job.statusError ? "重新查询" : "重试原请求"}
        </Button>
        {job.phase === "retry" && (
          <Button size="sm" variant="outline" onClick={job.dismiss}>
            停止跟踪
          </Button>
        )}
      </>
    );
  }
  const queued = job.phase === "queued";
  const message = job.creating
    ? "正在提交…"
    : job.phase === "checking"
      ? "正在查询…"
      : queued
        ? job.attempts
          ? "等待自动重试…"
          : "排队中…"
        : "语音生成中…";
  return (
    <>
      <span className="flex items-center gap-1.5" role="status">
        <Spinner />
        {message}
      </span>
      {queued && (
        <Button size="sm" variant="outline" onClick={job.cancel} disabled={job.canceling}>
          {job.canceling ? "正在取消…" : "取消任务"}
        </Button>
      )}
    </>
  );
}

export function GenerateButton() {
  const form = useTypedAppFormContext(ttsFormOptions);
  const { text, voiceId } = useStore(form.store, (s) => s.values);
  const { allVoices } = useTTSVoices();
  const job = useCurrentJob();
  const { billing, checkout, isPending, syncing } = useCheckout();

  if (job.active) return <JobStatus />;
  if (billing.isPending) return <span role="status">正在检查订阅…</span>;
  if (billing.isError) {
    return (
      <>
        <span role="alert">未能加载订阅信息</span>
        <Button size="sm" variant="outline" onClick={() => billing.refetch()}>
          重试
        </Button>
      </>
    );
  }

  const { action, message } = generationGate(
    billing.data,
    text,
    allVoices.some((v) => v.id === voiceId),
  );
  return (
    <>
      <span>{message}</span>
      <Button
        size="sm"
        className="w-full lg:w-auto"
        disabled={!action || isPending}
        onClick={action === "generate" ? () => form.handleSubmit() : checkout}
      >
        {syncing
          ? "正在同步订阅…"
          : isPending
            ? "正在跳转…"
            : action === "checkout"
              ? "开通月度订阅"
              : action === "portal"
                ? "管理订阅"
                : "生成语音"}
      </Button>
    </>
  );
}
