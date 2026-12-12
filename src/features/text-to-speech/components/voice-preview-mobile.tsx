"use client";

import { useRef, useState, useEffect } from "react";
import { Pause, Play, Download } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { VoiceAvatar } from "@/components/voice-avatar/voice-avatar";
import { audioFilename } from "../data/session";
import type { VoicePreviewPanel } from "./voice-preview-panel";

export function VoicePreviewMobile({
  audioUrl,
  voice,
  text,
  model,
}: React.ComponentProps<typeof VoicePreviewPanel>) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    const audio = audioRef.current;
    return () => audio?.pause();
  }, [audioUrl]);

  const togglePlayPause = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) audio.pause();
    else audio.play().catch(() => toast.error("播放失败，请稍后重试"));
  };

  return (
    <div className="border-t p-4">
      <audio
        ref={audioRef}
        src={audioUrl}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
      />
      <div className="grid grid-cols-[1fr_auto] items-center gap-4">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{text}</p>
          {voice && (
            <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
              <VoiceAvatar seed={voice.id ?? voice.name} name={voice.name} className="shrink-0" />
              <span className="truncate">{voice.name}</span>
              {model && <span>· {model}</span>}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" asChild>
            <a href={audioUrl} download={audioFilename(text)} aria-label="下载">
              <Download className="size-4" />
            </a>
          </Button>
          <Button
            variant="default"
            size="icon"
            className="rounded-full"
            aria-label={isPlaying ? "暂停" : "播放"}
            onClick={togglePlayPause}
          >
            {isPlaying ? <Pause className="fill-background" /> : <Play className="fill-background" />}
          </Button>
        </div>
      </div>
    </div>
  );
}
