"use client";

import { Button } from "@/components/ui/button";
import { VoiceAvatar } from "@/components/voice-avatar/voice-avatar";
import { useTRPC } from "@/trpc/client";
import { useInfiniteQuery } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { zhCN } from "date-fns/locale/zh-CN";
import { AudioLines, AudioWaveform, Clock } from "lucide-react";
import Link from "next/link";

export function SettingsPanelHistory() {
  const trpc = useTRPC();

  const history = useInfiniteQuery(trpc.generations.getAll.infiniteQueryOptions({}, {
    getNextPageParam: (page) => page.nextCursor,
  }));
  if (history.isPending) return <p className="p-4 text-sm">正在加载历史记录…</p>;
  if (!history.data) {
    return (
      <Button variant="outline" className="m-4" onClick={() => history.refetch()}>
        加载失败，点击重试
      </Button>
    );
  }
  const generations = history.data.pages.flatMap((page) => page.items);

  if (!generations.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8">
        <div className="relative flex w-25 items-center justify-center">

          <div className="absolute left-0 -rotate-30 rounded-full bg-muted p-3">
            <AudioLines className="size-4 text-muted-foreground" />
          </div>

          <div className="relative z-10 rounded-full bg-foreground p-3">
            <AudioWaveform className="size-4 text-background" />
          </div>

          <div className="absolute right-0 rotate-30 rounded-full bg-muted p-3">
            <Clock className="size-4 text-muted-foreground" />
          </div>

        </div>
        <p className="font-semibold tracking-tight text-foreground">
          暂无生成记录
        </p>
        <p className="max-w-48 text-center text-xs text-muted-foreground">
          生成一些音频后将会显示在这里
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1 p-2">
      {generations.map((generation) => (
        <Link
          href={`/text-to-speech/${generation.id}`}
          key={generation.id}
          className="flex items-center gap-3 rounded-lg p-3 text-left transition-colors hover:bg-muted"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="truncate text-sm font-medium text-foreground">
              {generation.text}
            </p>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <VoiceAvatar
                seed={generation.voiceId ?? generation.voiceName}
                name={generation.voiceName}
                className="shrink-0"
              />
              <span className="truncate">{generation.voiceName}</span>
              <span>&middot;</span>
              <span className="shrink-0">
                {formatDistanceToNow(
                  new Date(generation.createdAt),
                  {
                    addSuffix: true,
                    locale: zhCN,
                  },
                )}
              </span>
            </div>
          </div>
        </Link>
      ))}
      {history.hasNextPage && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => history.fetchNextPage()}
          disabled={history.isFetchingNextPage}
        >
          {history.isFetchingNextPage ? "正在加载…" : history.isFetchNextPageError ? "加载失败，点击重试" : "加载更多"}
        </Button>
      )}
    </div>
  );
}
