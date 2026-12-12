import { parseBuffer } from "music-metadata";
import { audioFormat, validDuration, validateUploadSize } from "@/features/voices/data/uploads";

const containers: Record<string, string> = {
  WAVE: "audio/wav",
  MPEG: "audio/mpeg",
  FLAC: "audio/flac",
  Ogg: "audio/ogg",
};

export async function validateVoiceFile(buffer: Buffer, mime: string) {
  if (!validateUploadSize(buffer.length)) throw new Error("音频大小应在 20 MB 以内");
  const expected = audioFormat(mime);
  if (!expected) throw new Error("仅支持 WAV、MP3、FLAC 或 OGG 音频");
  // Detect the container from the bytes, without trusting the browser's MIME type.
  const metadata = await parseBuffer(buffer, undefined, { duration: true, skipCovers: true }).catch(
    () => null,
  );
  const format = metadata?.format;
  if (!format || containers[format.container ?? ""] !== expected || !format.sampleRate) {
    throw new Error("文件内容与音频格式不符");
  }
  if (!validDuration(format.duration ?? 0)) throw new Error("请提供至少 10 秒的有效音频");
  return expected;
}
