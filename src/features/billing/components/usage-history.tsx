"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useTRPC } from "@/trpc/client";

const labels = { RESERVED: "已预留", CONSUMED: "已用", RELEASED: "已释放" };

function Records() {
  const trpc = useTRPC();
  const history = useInfiniteQuery(
    trpc.billing.getUsageHistory.infiniteQueryOptions(
      {},
      {
        getNextPageParam: (page) => page.nextCursor,
        staleTime: 0,
      },
    ),
  );
  if (history.isPending) return <p role="status">正在加载…</p>;
  if (!history.data) {
    return (
      <Button variant="outline" onClick={() => history.refetch()}>
        加载失败，点击重试
      </Button>
    );
  }
  const records = history.data.pages.flatMap((page) => page.items);
  if (!records.length) return <p className="text-sm">暂无用量记录</p>;

  return (
    <div className="max-h-[60dvh] overflow-y-auto text-sm tabular-nums">
      <ul className="divide-y">
        {records.map((record) => (
          <li key={record.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <time className="text-xs text-muted-foreground">
              {new Date(record.createdAt).toLocaleString("zh-CN")}
            </time>
            <span>
              {labels[record.state]} {record.chars.toLocaleString("zh-CN")} 字符
            </span>
          </li>
        ))}
      </ul>
      {history.hasNextPage && (
        <Button
          variant="outline"
          size="sm"
          className="mt-2 w-full"
          onClick={() => history.fetchNextPage()}
          disabled={history.isFetchingNextPage}
        >
          {history.isFetchingNextPage
            ? "加载中…"
            : history.isFetchNextPageError
              ? "加载失败，点击重试"
              : "加载更多"}
        </Button>
      )}
    </div>
  );
}

export function UsageHistory() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="link" size="xs" className="px-0">
          用量明细
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>团队用量明细</DialogTitle>
          <DialogDescription>每次生成会预留字符，成功后计入用量，失败或取消后释放。</DialogDescription>
        </DialogHeader>
        <Records />
      </DialogContent>
    </Dialog>
  );
}
