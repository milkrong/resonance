"use client";

import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import Link from "next/link";
import { editorDraft } from "@/features/text-to-speech/data/session";
import { useSpeechDraft, useSpeechScope } from "@/features/text-to-speech/hooks/use-speech-draft";
import { countChars, TEXT_MAX_LENGTH } from "@/features/text-to-speech/data/constants";

const subscribe = () => () => {};

export function TextInputPanel() {
  const scope = useSpeechScope();
  const resume = useSyncExternalStore(subscribe, () => Boolean(scope && editorDraft.read(scope)), () => false);
  const [text, setText] = useState("");
  const openSpeech = useSpeechDraft();
  const chars = countChars(text);
  const tooLong = chars > TEXT_MAX_LENGTH;

  return (
    <div className="rounded-[22px] bg-linear-185 from-[#ff8ee3] from-15% via-[#57d7e0] via-39% to-[#dbf1f2] to-85% p-0.5 shadow-[0_0_0_4px_white]">
      <div className="rounded-[20px] bg-[#F9F9F9] p-1">
        <div className="space-y-4 rounded-2xl bg-white p-4 drop-shadow-xs">
          <Textarea
            placeholder="开始输入或在此粘贴你的文本……"
            aria-label="待朗读的文本"
            aria-invalid={tooLong}
            aria-describedby="draft-count"
            className="min-h-35 resize-none border-0 bg-transparent p-0 shadow-none focus-visible:ring-0"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <p
            id="draft-count"
            className="text-right text-xs text-muted-foreground tabular-nums data-[invalid=true]:text-destructive"
            data-invalid={tooLong}
          >
            {tooLong && "已超出字数限制，"}{chars.toLocaleString("zh-CN")} / {TEXT_MAX_LENGTH.toLocaleString("zh-CN")} 个字符
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 p-3">
          {resume && <Button asChild size="sm" variant="outline"><Link href="/text-to-speech">继续编辑草稿</Link></Button>}
          <Button
            size="sm"
            disabled={!chars || tooLong}
            onClick={() => openSpeech(text)}
            className="w-full lg:w-auto"
          >
            前往文字转语音
          </Button>
        </div>
      </div>
    </div>
  );
}
