import { permittedVoice } from "./voice-access";
import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import type { GenerationJob, Prisma } from "@/generated/prisma/client";
import { countChars, resolveLanguage, type SpeechInput } from "@/features/text-to-speech/data/constants";
import { currentPeriod, lockOrganization } from "./billing-store";
import { prisma } from "./db";
import { env } from "./env";

const MAX_ATTEMPTS = 3;
const LEASE_MS = 32 * 60_000;
const MAX_AGE_MS = 2 * 60 * 60_000;
type Tx = Prisma.TransactionClient;

function findVoice(tx: Tx, orgId: string, id: string) {
  return tx.voice.findUnique({
    where: { id, AND: permittedVoice(), OR: [{ variant: "SYSTEM" }, { variant: "CUSTOM", orgId }] },
    select: { name: true, r2ObjectKey: true },
  });
}

export function enqueue(ctx: { orgId: string; userId: string }, input: SpeechInput) {
  const { orgId, userId } = ctx;
  const { requestId, voiceId } = input;
  const chars = countChars(input.text);
  const inputHash = createHash("sha256")
    .update(JSON.stringify([userId, input]))
    .digest("hex");
  return prisma.$transaction(
    async (tx) => {
      await lockOrganization(tx, orgId);
      const existing = await tx.generationJob.findUnique({
        where: { orgId_requestId: { orgId, requestId } },
        select: { id: true, inputHash: true },
      });
      if (existing) {
        if (inputHash !== existing.inputHash)
          throw new TRPCError({ code: "CONFLICT", message: "REQUEST_CONFLICT" });
        return { jobId: existing.id };
      }
      if (!env.GENERATION_ENABLED)
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "GENERATION_DISABLED" });
      const period = await currentPeriod(orgId, tx);
      if (!period) throw new TRPCError({ code: "FORBIDDEN", message: "SUBSCRIPTION_REQUIRED" });
      const recent = await tx.generationJob.count({
        where: { orgId, createdAt: { gte: new Date(Date.now() - 60_000) } },
      });
      if (recent >= 10) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "RATE_LIMITED" });
      const voice = await findVoice(tx, orgId, voiceId);
      if (!voice?.r2ObjectKey) throw new TRPCError({ code: "NOT_FOUND", message: "声音音频不可用" });
      const reserved = await tx.$executeRaw`
      UPDATE "UsagePeriod" SET reserved = reserved + ${chars}
      WHERE id = ${period.id} AND NOT revoked AND used + reserved + ${chars} <= quota`;
      if (!reserved) throw new TRPCError({ code: "FORBIDDEN", message: "QUOTA_EXCEEDED" });
      const job = await tx.generationJob.create({
        data: {
          ...input,
          orgId,
          userId,
          voiceName: voice.name,
          inputHash,
          language: resolveLanguage(input.text, input.language),
          usage: { create: { orgId, periodId: period.id, chars } },
        },
        select: { id: true },
      });
      return { jobId: job.id };
    },
    { timeout: 40_000 },
  );
}

async function settle(tx: Tx, jobId: string, consume: boolean) {
  const { periodId, chars } = await tx.usageRecord.update({
    where: { jobId, state: "RESERVED" },
    data: { state: consume ? "CONSUMED" : "RELEASED" },
  });
  await tx.usagePeriod.update({
    where: { id: periodId },
    data: { reserved: { decrement: chars }, used: { increment: consume ? chars : 0 } },
  });
}

const terminal = { text: "", leaseUntil: null };

export function cancelJob(orgId: string, id: string) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.generationJob.updateMany({
      where: { id, orgId, status: "PENDING" },
      data: { ...terminal, status: "CANCELED" },
    });
    if (!count) throw new TRPCError({ code: "CONFLICT", message: "任务已开始或不存在" });
    await settle(tx, id, false);
    return { id };
  });
}

// Attempts fence a worker that resumes after another process reclaimed its lease.
export function claimJob() {
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const expired = new Date(now.getTime() - MAX_AGE_MS);
    const [job] = await tx.$queryRaw<GenerationJob[]>`
      SELECT * FROM "GenerationJob"
      WHERE (status = 'PENDING' AND "availableAt" <= ${now}
        AND (${env.GENERATION_ENABLED} OR "createdAt" < ${expired}))
        OR (status = 'PROCESSING' AND "leaseUntil" <= ${now})
      ORDER BY "availableAt", id LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!job) return null;
    const where = { id: job.id };
    if (job.attempts >= MAX_ATTEMPTS || job.createdAt < expired || !env.GENERATION_ENABLED) {
      await tx.generationJob.update({
        where,
        data: { ...terminal, status: "FAILED", error: "任务超时，请重试" },
      });
      await settle(tx, job.id, false);
      return null;
    }
    return tx.generationJob.update({
      where,
      data: {
        status: "PROCESSING",
        attempts: { increment: 1 },
        leaseUntil: new Date(now.getTime() + LEASE_MS),
        error: null,
      },
    });
  });
}

export class PermanentError extends Error {}

interface AudioIO {
  synthesize(job: GenerationJob, voiceKey: string): Promise<Buffer>;
  upload(key: string, buffer: Buffer): Promise<void>;
}

async function checkAccess(tx: Tx, job: GenerationJob) {
  const allowed = await tx.usageRecord.findFirst({
    where: {
      jobId: job.id,
      state: "RESERVED",
      period: { revoked: false, subscription: { orgId: job.orgId, account: { suspended: false } } },
    },
    select: { id: true },
  });
  if (!allowed) throw new PermanentError("订阅已暂停");
}

export async function runJob(job: GenerationJob, io: AudioIO) {
  const { id, orgId, attempts, voiceId, language } = job;
  const where = { id, attempts, status: "PROCESSING" as const, leaseUntil: { gt: new Date() } };
  const key = `generations/orgs/${orgId}/${id}-${attempts}`;
  try {
    if (!(await prisma.generationJob.findFirst({ where, select: { id: true } }))) return;
    await checkAccess(prisma, job);
    const voice = await findVoice(prisma, orgId, voiceId);
    if (!voice?.r2ObjectKey) throw new PermanentError("声音已删除或授权已到期");
    const buffer = await io.synthesize(job, voice.r2ObjectKey);
    // A crash or lost lease leaves a delayed delete for this attempt's private object.
    await prisma.audioCleanup.create({ data: { key, availableAt: new Date(Date.now() + LEASE_MS) } });
    await io.upload(key, buffer);
    await prisma.$transaction(
      async (tx) => {
        await lockOrganization(tx, orgId);
        const { count } = await tx.generationJob.updateMany({
          where: { ...where, leaseUntil: { gt: new Date() } },
          data: { ...terminal, status: "SUCCEEDED" },
        });
        if (!count) return;
        await checkAccess(tx, job);
        if ((await findVoice(tx, orgId, voiceId))?.r2ObjectKey !== voice.r2ObjectKey) {
          throw new PermanentError("声音已变更或授权已到期");
        }
        await tx.generation.create({
          data: {
            orgId,
            voiceId,
            voiceName: job.voiceName,
            text: job.text,
            language,
            model: language === "zh" ? "multilingual" : "turbo",
            temperature: job.temperature,
            topP: job.topP,
            topK: job.topK,
            repetitionPenalty: job.repetitionPenalty,
            r2ObjectKey: key,
            job: { connect: { id } },
          },
        });
        await settle(tx, id, true);
        await tx.audioCleanup.delete({ where: { key } });
      },
      { timeout: 40_000 },
    );
  } catch (error) {
    const permanent = error instanceof PermanentError;
    const retry = !permanent && attempts < MAX_ATTEMPTS;
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.generationJob.updateMany({
        where: { ...where, leaseUntil: { gt: new Date() } },
        data: retry
          ? { status: "PENDING", availableAt: new Date(Date.now() + 5000 * attempts), leaseUntil: null }
          : { ...terminal, status: "FAILED", error: permanent ? error.message : "生成失败，请稍后重试" },
      });
      if (count && !retry) await settle(tx, id, false);
    });
  }
}
