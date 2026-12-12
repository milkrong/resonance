import { randomUUID } from "node:crypto";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { hasActiveSubscription } from "@/lib/billing-store";
import { prisma } from "@/lib/db";
import { uploadAudio } from "@/lib/r2";
import { validateVoiceFile } from "@/lib/voice-file";
import { CONSENT_VERSION, MAX_UPLOAD_BYTES, validateUploadSize } from "@/features/voices/data/uploads";
import { VOICE_CATEGORIES } from "@/features/voices/data/voice-categories";

const createVoiceSchema = z.object({
  name: z.string().trim().min(1).max(80),
  category: z.enum(VOICE_CATEGORIES),
  language: z
    .string()
    .max(64)
    .refine((tag) => {
      try {
        return Boolean(new Intl.Locale(tag).language);
      } catch {
        return false;
      }
    }),
  description: z.string().trim().max(500).optional(),
  consent: z.literal(CONSENT_VERSION),
});

function failure(error: string, status: number) {
  return Response.json({ error }, { status });
}

export async function POST(request: Request) {
  const { userId, orgId } = await auth();
  if (!userId || !orgId) return failure("未授权", 401);
  if (!(await hasActiveSubscription(orgId))) return failure("SUBSCRIPTION_REQUIRED", 403);

  // Bound the entire multipart body, including chunked transfers and form fields.
  const limit = MAX_UPLOAD_BYTES + 64 * 1024;
  const tooLarge = () => failure("音频文件超过 20 MB 大小限制", 413);
  if (!request.body) return failure("请上传音频文件", 400);
  if (Number(request.headers.get("content-length")) > limit) return tooLarge();
  let total = 0;
  const bounded = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        total += chunk.length;
        if (total > limit) controller.error(new Error("Payload too large"));
        else controller.enqueue(chunk);
      },
    }),
  );
  const form = await new Response(bounded, { headers: request.headers }).formData().catch(() => null);
  if (total > limit) return tooLarge();
  if (!form) return failure("无法读取音频表单", 400);
  const validation = createVoiceSchema.safeParse(Object.fromEntries(form));
  if (!validation.success) return failure("请检查声音信息并确认声音克隆授权", 400);
  const { consent, ...data } = validation.data;
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return failure("请上传音频文件", 400);
  if (!validateUploadSize(file.size)) return tooLarge();
  const buffer = Buffer.from(await file.arrayBuffer());
  let contentType;
  try {
    contentType = await validateVoiceFile(buffer, file.type);
  } catch (error) {
    return failure(error instanceof Error ? error.message : "无效音频", 422);
  }

  const id = randomUUID();
  const key = `voices/orgs/${orgId}/${id}`;
  try {
    await prisma.audioCleanup.create({ data: { key, availableAt: new Date(Date.now() + 3600_000) } });
    await uploadAudio({ key, buffer, contentType });
    await prisma.$transaction([
      prisma.voice.create({ data: { id, orgId, ...data, variant: "CUSTOM", r2ObjectKey: key } }),
      prisma.voiceConsent.create({ data: { voiceId: id, orgId, userId, version: consent } }),
      prisma.audioCleanup.delete({ where: { key } }),
    ]);
  } catch {
    return failure("创建声音失败，请重试", 500);
  }
  return Response.json({ name: data.name, message: "声音创建成功" }, { status: 201 });
}
