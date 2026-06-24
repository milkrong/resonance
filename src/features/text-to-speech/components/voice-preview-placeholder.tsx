import Link from "next/link";
import { AudioLines, BookOpen, Sparkles, Volume2 } from "lucide-react";

import { Button } from "@/components/ui/button";

export function VoicePreviewPlaceholder() {
  return (
    <div className="hidden flex-1 lg:flex h-full flex-col items-center justify-center gap-6 border-t">
      <div className="flex flex-col items-center gap-3">
        <div className="relative flex w-32 items-center justify-center">
          
          <div className="absolute left-0 -rotate-30 rounded-full bg-muted p-4">
            <Volume2 className="size-5 text-muted-foreground" />
          </div>

          <div className="relative z-10 rounded-full bg-foreground p-4">
            <Sparkles className="size-5 text-background" />
          </div>

          <div className="absolute right-0 -rotate-30 rounded-full bg-muted p-4">
            <AudioLines className="size-5 text-muted-foreground" />
          </div>

        </div>

        <p className="text-lg font-semibold tracking-tight text-foreground">
          预览将显示在这里
        </p>
        <p className="max-w-64 text-center text-sm text-muted-foreground">
          生成完成后，你的音频结果会显示在这里。请稍候片刻。
        </p>
      </div>
      <Button variant="outline" size="sm" asChild>
        <Link href="mailto:business@codewithantonio.com">
          <BookOpen />
          不知道如何操作？
        </Link>
      </Button>
    </div>
  );
};