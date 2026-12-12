"use client";

import { useStore } from "@tanstack/react-form";
import { Languages } from "lucide-react";

import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTypedAppFormContext } from "@/hooks/use-app-form";
import { countChars, resolveLanguage, TEXT_MAX_LENGTH, type SpeechLanguage } from "../data/constants";
import { ttsFormOptions, useCurrentJob } from "./text-to-speech-form";
import { GenerateButton } from "./generate-button";
import { PromptSuggestions } from "./prompt-suggestions";
import { SettingsDrawer } from "./settings-drawer";
import { HistoryDrawer } from "./history-drawer";
import { VoiceSelectorButton } from "./voice-selector-button";

export function TextInputPanel() {
  const form = useTypedAppFormContext(ttsFormOptions);
  const text = useStore(form.store, (s) => s.values.text);
  const language = useStore(form.store, (s) => s.values.language);
  const { active } = useCurrentJob();
  const chars = countChars(text);
  const tooLong = chars > TEXT_MAX_LENGTH;
  const detected = resolveLanguage(text, "auto") === "zh" ? "中文" : "英语";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative min-h-16 flex-1">
        <form.Field name="text">
          {(field) => (
            <Textarea
              value={field.state.value}
              onChange={(e) => field.handleChange(e.target.value)}
              placeholder="在此输入或粘贴你的文本…"
              aria-label="待朗读的文本"
              aria-invalid={tooLong}
              aria-describedby="speech-count"
              className="absolute inset-0 h-full resize-none border-0 bg-transparent p-4 pb-6 lg:p-6 lg:pb-8 text-base! leading-relaxed tracking-tight shadow-none wrap-break-word focus-visible:ring-0"
              readOnly={active}
            />
          )}
        </form.Field>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-linear-to-t from-background to-transparent" />
      </div>
      <div className="space-y-3 p-4 pt-0 lg:p-6 lg:pt-0">
        {!text && (
          <div className="hidden max-h-32 overflow-y-auto lg:block">
            <PromptSuggestions onSelect={(prompt) => form.setFieldValue("text", prompt)} />
          </div>
        )}
        <div className="flex items-center gap-2 lg:hidden">
          <SettingsDrawer>
            <VoiceSelectorButton />
          </SettingsDrawer>
          <HistoryDrawer />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Select
            value={language}
            onValueChange={(value: SpeechLanguage) => form.setFieldValue("language", value)}
            disabled={active}
          >
            <SelectTrigger size="sm" aria-label="朗读语言" className="text-xs">
              <Languages />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">自动识别{chars ? ` · ${detected}` : ""}</SelectItem>
              <SelectItem value="zh">中文</SelectItem>
              <SelectItem value="en">英语</SelectItem>
            </SelectContent>
          </Select>
          <p
            id="speech-count"
            className="text-xs text-muted-foreground tabular-nums data-[invalid=true]:text-destructive"
            data-invalid={tooLong}
          >
            {tooLong && "已超出限制，"}{chars.toLocaleString("zh-CN")} / {TEXT_MAX_LENGTH.toLocaleString("zh-CN")} 字符
          </p>
        </div>
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <GenerateButton />
        </div>
      </div>
    </div>
  );
}
