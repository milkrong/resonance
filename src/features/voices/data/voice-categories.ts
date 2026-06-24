import type { VoiceCategory } from "@/generated/prisma/client";

export const VOICE_CATEGORY_LABELS: Record<VoiceCategory, string> = {
  AUDIOBOOK: "有声书",
  CONVERSATIONAL: "对话",
  CUSTOMER_SERVICE: "客服",
  GENERAL: "通用",
  NARRATIVE: "叙述",
  CHARACTERS: "角色",
  MEDITATION: "冥想",
  MOTIVATIONAL: "励志",
  PODCAST: "播客",
  ADVERTISING: "广告",
  VOICEOVER: "配音",
  CORPORATE: "企业",
};

export const VOICE_CATEGORIES = Object.keys(
  VOICE_CATEGORY_LABELS,
) as VoiceCategory[];
