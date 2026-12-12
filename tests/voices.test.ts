import { expect, it } from "vitest";
import locales from "locale-codes";
import { parseLanguage, regionOf } from "@/features/voices/data/countries";
import { audioFormat, validDuration, validateUploadSize } from "@/features/voices/data/uploads";
import { validateVoiceFile } from "@/lib/voice-file";

it("displays every known locale and safely handles scripts and malformed tags", () => {
  for (const { tag } of locales.all) {
    if (tag) expect(parseLanguage(tag).region).toBeTruthy();
  }
  expect(regionOf("zh-Hans-CN")).toBe("CN");
  expect(regionOf("sr-latn-rs")).toBe("RS");
  expect(parseLanguage("zh-Hant-TW").flag).toBe("🇹🇼");
  expect(parseLanguage("en-001").flag).toBe("");
  expect(parseLanguage("not-a-$$$").flag).toBe("");
});

it("enforces a 20 MiB and 10 second boundary and known types", () => {
  expect(validateUploadSize(20 * 1024 ** 2)).toBe(true);
  expect(validateUploadSize(20 * 1024 ** 2 + 1)).toBe(false);
  expect(validateUploadSize(0)).toBe(false);
  expect(validDuration(10)).toBe(true);
  expect(validDuration(9.99)).toBe(false);
  expect(validDuration(Infinity)).toBe(false);
  expect(audioFormat("audio/x-wav")).toBe("audio/wav");
  expect(audioFormat("text/html")).toBeUndefined();
});

function makeWav(seconds: number) {
  const data = Buffer.alloc(44 + 16000 * seconds);
  data.write("RIFF");
  data.writeUInt32LE(data.length - 8, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(8000, 24);
  data.writeUInt32LE(16000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(data.length - 44, 40);
  return data;
}
it("validates actual format and duration, independent of browser metadata", async () => {
  await expect(validateVoiceFile(makeWav(10), "audio/wav")).resolves.toBe("audio/wav");
  await expect(validateVoiceFile(makeWav(9), "audio/wav")).rejects.toThrow("10");
  await expect(validateVoiceFile(makeWav(10), "audio/mpeg")).rejects.toThrow();
  await expect(validateVoiceFile(Buffer.from("wrong"), "audio/wav")).rejects.toThrow();
});
