import type { GenerationJob } from "@/generated/prisma/client";
import { chatterbox } from "./chatterbox-client";
import { prisma } from "./db";
import { PermanentError } from "./jobs";
import { deleteAudio, uploadAudio } from "./r2";

export const jobAudio = {
  async synthesize(job: GenerationJob, voiceKey: string) {
    const zh = job.language === "zh";
    const { data, response } = await chatterbox.POST("/generate", {
      body: {
        prompt: job.text,
        language: zh ? "zh" : "en",
        voice_key: voiceKey,
        temperature: job.temperature,
        top_p: job.topP,
        repetition_penalty: job.repetitionPenalty,
        ...(!zh && { top_k: job.topK, norm_loudness: true }),
      },
      parseAs: "arrayBuffer",
      signal: AbortSignal.timeout(30 * 60_000),
    });
    if (!response.ok || !(data instanceof ArrayBuffer)) {
      if (response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status)) {
        throw new PermanentError("无法处理该声音或文本，请检查输入");
      }
      throw new Error("Inference unavailable");
    }
    const wav = Buffer.from(data);
    if (
      response.headers.get("content-type")?.split(";")[0] !== "audio/wav" ||
      wav.length <= 44 ||
      wav.toString("ascii", 0, 4) !== "RIFF" ||
      wav.toString("ascii", 8, 12) !== "WAVE" ||
      wav.readUInt32LE(4) + 8 !== wav.length
    ) {
      throw new Error("Invalid WAV");
    }
    return wav;
  },
  upload: (key: string, buffer: Buffer) => uploadAudio({ key, buffer }),
};

export async function cleanupNextAudio() {
  const task = await prisma.audioCleanup.findFirst({
    where: { availableAt: { lte: new Date() } },
    orderBy: { availableAt: "asc" },
  });
  if (!task) return false;
  const { key, attempts } = task;
  const lease = await prisma.audioCleanup.updateMany({
    where: { key, attempts },
    data: { attempts: { increment: 1 }, availableAt: new Date(Date.now() + 120_000) },
  });
  if (!lease.count) return false;
  try {
    const [generation, voice] = await Promise.all([
      prisma.generation.findFirst({ where: { r2ObjectKey: key }, select: { id: true } }),
      prisma.voice.findFirst({ where: { r2ObjectKey: key }, select: { id: true } }),
    ]);
    if (!generation && !voice) await deleteAudio(key);
    await prisma.audioCleanup.deleteMany({ where: { key } });
  } catch {
    console.error("Audio cleanup retry", attempts + 1);
    await prisma.audioCleanup.updateMany({
      where: { key, attempts: attempts + 1 },
      data: { availableAt: new Date(Date.now() + Math.min(3600, 30 * 2 ** attempts) * 1000) },
    });
  }
  return true;
}
