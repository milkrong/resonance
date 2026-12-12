import { expect, test } from "vitest";
import { countChars, resolveLanguage, speechInput } from "@/features/text-to-speech/data/constants";

test("quota counts Unicode code points after trimming, including punctuation and internal whitespace", () => {
  expect(countChars("  你 🙂!  ")).toBe(4);
  expect(countChars("  \t ")).toBe(0);
});
test("automatic language follows Han, explicit language always wins", () => {
  expect(resolveLanguage("Hello 世界", "auto")).toBe("zh");
  expect(resolveLanguage("Hello world!", "auto")).toBe("en");
  expect(resolveLanguage("Hello 世界", "en")).toBe("en");
  expect(resolveLanguage("123", "zh")).toBe("zh");
});
test("only 1–5000 meaningful code points can be queued and topK is integral", () => {
  const base = { voiceId: "voice", requestId: crypto.randomUUID(), language: "auto" };
  expect(speechInput.safeParse({ ...base, text: "  " }).success).toBe(false);
  expect(speechInput.safeParse({ ...base, text: "🙂".repeat(5000) }).success).toBe(true);
  expect(speechInput.safeParse({ ...base, text: "a".repeat(5001) }).success).toBe(false);
  expect(speechInput.safeParse({ ...base, text: "Hi", topK: 1.5 }).success).toBe(false);
});
