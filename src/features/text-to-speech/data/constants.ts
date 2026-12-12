import { z } from "zod";

export const TEXT_MAX_LENGTH = 5000;
export const languages = ["auto", "zh", "en"] as const;
export type SpeechLanguage = (typeof languages)[number];

export function countChars(text: string) {
  return Array.from(text.trim()).length;
}
export function resolveLanguage(text: string, language: SpeechLanguage): "en" | "zh" {
  if (language !== "auto") return language;
  return /\p{Script=Han}/u.test(text) ? "zh" : "en";
}

export const speechInput = z.object({
  requestId: z.uuid(),
  text: z.string().trim().min(1).max(TEXT_MAX_LENGTH * 2)
    .refine((text) => countChars(text) <= TEXT_MAX_LENGTH, "文字不能超过 5,000 个字符"),
  voiceId: z.string().min(1).max(128),
  language: z.enum(languages).default("auto"),
  temperature: z.number().min(0.01).max(2).default(0.8),
  topP: z.number().min(0.01).max(1).default(0.95),
  topK: z.number().int().min(1).max(10000).default(1000),
  repetitionPenalty: z.number().min(1).max(2).default(1.2),
});
export type SpeechInput = z.infer<typeof speechInput>;
