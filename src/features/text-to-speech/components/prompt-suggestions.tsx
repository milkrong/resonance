"use client";

import {
  BookOpen,
  Smile,
  Mic,
  Languages,
  Clapperboard,
  Gamepad2,
  Podcast,
  Brain,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";

import type { LucideIcon } from "lucide-react";

const PROMPT_SUGGESTIONS: {
  label: string;
  prompt: string;
  icon: LucideIcon;
}[] = [
  {
    label: "讲一个故事",
    prompt:
      "在云雾缭绕的群山之间，有一座小村庄，住着一位年迈的钟表匠。他做的钟从不报准时间，却总能道出真相。一个雨夜，一位陌生人推门而入，想要一座能让他看见未来的钟。",
    icon: BookOpen,
  },
  {
    label: "讲个冷笑话",
    prompt:
      "为什么科学家不相信原子呢？因为原子构成了世间万物，什么都能“编”出来！说真的，我曾问一个原子是不是很积极乐观，它说它刚刚失去了一个电子。我问：你确定吗？它回答：我很“正”确定！",
    icon: Smile,
  },
  {
    label: "录制一段广告",
    prompt:
      "向您隆重介绍——亮豆咖啡，这是您尝过的最顺滑的烘焙。精选高海拔庄园的咖啡豆，慢火烘焙，每周新鲜直达您的家门。用一杯不凡，唤醒每个清晨。今天就试试亮豆咖啡，首袋免费赠送。",
    icon: Mic,
  },
  {
    label: "用多种语言朗读",
    prompt:
      "大家好，欢迎收听！今天我们将开启一段环游世界的旅程。你好，很高兴见到你。Bonjour, comment allez-vous? Hola, bienvenidos a todos. こんにちは、ようこそ。让我们一起感受语言之美。",
    icon: Languages,
  },
  {
    label: "演绎一段电影戏剧",
    prompt:
      "雨点重重地敲打着窗户，她转过身面对他。“你早就知道了，对吧？”她低声说，声音几乎要破碎。他向前一步，咬紧牙关。“我只是做了我必须做的事。”两人之间的沉默，比窗外的风暴更加震耳欲聋。",
    icon: Clapperboard,
  },
  {
    label: "扮演游戏角色",
    prompt:
      "听好了，冒险者。灰谷之境正在崩塌，永恒水晶已碎裂成七块。唯有你能让它重归完整。鼓起勇气，磨利你的剑刃，到黎明之门来见我。时间，已经不站在我们这一边了。",
    icon: Gamepad2,
  },
  {
    label: "介绍你的播客",
    prompt:
      "大家好，欢迎回到新一期的《好奇心》——在这档播客里，我们一起探寻那些塑造世界的故事、科学与奇思妙想。我是你们的主持人，今天我们请来了一位非凡的嘉宾，他将颠覆你以为自己知道的一切。",
    icon: Podcast,
  },
  {
    label: "引导一节冥想课",
    prompt:
      "闭上眼睛，深深地吸一口气。轻轻地屏住……然后缓缓呼出。感受一天的疲惫慢慢消融。随着每一次呼吸，你都更深地沉入平静。此刻，你无需去往任何地方。就在这里，就在当下。吸入安宁，呼出紧绷。",
    icon: Brain,
  },
];

export function PromptSuggestions({
  onSelect,
}: {
  onSelect: (prompt: string) => void;
}) {
  return (
    <div className="space-y-2.5">
      <p className="text-sm text-muted-foreground">快速开始</p>
      <div className="flex flex-wrap gap-2">
        {PROMPT_SUGGESTIONS.map((suggestion) => (
          <Badge
            key={suggestion.label}
            variant="outline"
            className="cursor-pointer gap-1.5 py-1 px-2.5 text-xs hover:bg-accent rounded-md"
            onClick={() => onSelect(suggestion.prompt)}
          >
            <suggestion.icon className="size-3.5 shrink-0" />
            {suggestion.label}
          </Badge>
        ))}
      </div>
    </div>
  );
};