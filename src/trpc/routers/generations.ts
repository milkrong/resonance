import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { speechInput } from "@/features/text-to-speech/data/constants";
import { prisma } from "@/lib/db";
import { cancelJob, enqueue } from "@/lib/jobs";
import { createTRPCRouter, orgProcedure } from "../init";

const byId = z.object({ id: z.string().min(1).max(128) });

export const generationsRouter = createTRPCRouter({
  getById: orgProcedure.input(byId).query(async ({ input, ctx }) => {
    const generation = await prisma.generation.findUnique({
      where: { id: input.id, orgId: ctx.orgId },
      omit: { orgId: true, r2ObjectKey: true },
    });
    if (!generation) throw new TRPCError({ code: "NOT_FOUND" });
    return { ...generation, audioUrl: `/api/audio/${generation.id}` };
  }),

  getAll: orgProcedure
    .input(z.object({ cursor: z.string().max(128).optional() }))
    .query(async ({ ctx, input }) => {
      const items = await prisma.generation.findMany({
        where: { orgId: ctx.orgId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...(input.cursor ? { cursor: { id: input.cursor, orgId: ctx.orgId }, skip: 1 } : {}),
        take: 21,
        select: { id: true, text: true, voiceId: true, voiceName: true, createdAt: true },
      });
      const nextCursor = items.length > 20 ? items[19].id : undefined;
      const summaries = items.slice(0, 20).map(({ text, ...row }) => ({
        ...row,
        text: Array.from(text).slice(0, 120).join(""),
      }));
      return { items: summaries, nextCursor };
    }),

  create: orgProcedure.input(speechInput).mutation(({ ctx, input }) => enqueue(ctx, input)),
  getJob: orgProcedure.input(byId).query(async ({ ctx, input }) => {
    const job = await prisma.generationJob.findUnique({
      where: { id: input.id, orgId: ctx.orgId },
      select: { id: true, status: true, generationId: true, error: true, attempts: true },
    });
    if (!job) throw new TRPCError({ code: "NOT_FOUND" });
    return job;
  }),
  cancel: orgProcedure.input(byId).mutation(({ ctx, input }) => cancelJob(ctx.orgId, input.id)),
});
