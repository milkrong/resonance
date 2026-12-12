import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

const identity = vi.hoisted(() => ({
  userId: "user_fixture",
  orgId: "org_" + crypto.randomUUID(),
  orgRole: "org:member",
}));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => identity }));
vi.mock("@/lib/r2", () => ({ uploadAudio: vi.fn(), deleteAudio: vi.fn() }));
vi.mock("@/lib/billing-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/billing-store")>()),
  hasActiveSubscription: async () => true,
}));

import { prisma } from "@/lib/db";
import { appRouter } from "@/trpc/routers/_app";
import { POST } from "@/app/api/voices/create/route";
import { uploadAudio } from "@/lib/r2";
import { CONSENT_VERSION } from "@/features/voices/data/uploads";

const orgId = identity.orgId;
const caller = appRouter.createCaller({});
const url = process.env.TEST_DATABASE_URL;
if (
  url &&
  (!["localhost", "127.0.0.1"].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith("_test"))
)
  throw new Error("Use a local *_test database");

it("blocks non-admin checkout and portal access before contacting Stripe", async () => {
  await expect(caller.billing.createCheckout()).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(caller.billing.createPortalSession()).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(await caller.billing.getStatus()).toMatchObject({ canManage: false, configured: false });
  identity.orgRole = "org:admin";
  await expect(caller.billing.createCheckout()).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  identity.orgRole = "org:member";
});

describe.skipIf(!url)("team data boundaries", () => {
  const other = randomUUID();
  beforeAll(async () => {
    const data = {
      orgId,
      text: "示例",
      voiceName: "测试",
      temperature: 0.8,
      topP: 0.95,
      topK: 100,
      repetitionPenalty: 1.2,
      createdAt: new Date(),
      r2ObjectKey: "private",
    };
    await prisma.generation.createMany({
      data: [
        ...Array.from({ length: 23 }, () => ({ ...data, id: randomUUID() })),
        { ...data, id: other, orgId: "foreign" },
      ],
    });
  });
  it("paginates tied timestamps and permits historical access without a subscription", async () => {
    const first = await caller.generations.getAll({});
    const last = await caller.generations.getAll({ cursor: first.nextCursor });
    expect(first.items).toHaveLength(20);
    expect(last.items).toHaveLength(3);
    expect(last.nextCursor).toBeUndefined();
    const ids = new Set([...first.items, ...last.items].map((row) => row.id));
    expect(ids.size).toBe(23);
    expect(ids.has(other)).toBe(false);
    const entry = await caller.generations.getById({ id: first.items[0].id });
    expect(entry).not.toHaveProperty("r2ObjectKey");
    await expect(caller.generations.getById({ id: other })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("requires explicit cloning consent, stores its version and queues voice removal", async () => {
    const data = new FormData();
    data.set("name", "本地测试");
    data.set("language", "zh-Hans-CN");
    data.set("category", "GENERAL");
    const wav = Buffer.alloc(44 + 160000);
    wav.write("RIFF");
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(16000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(160000, 40);
    data.set("file", new File([wav], "recording.wav", { type: "audio/wav" }));
    const send = () =>
      POST(new Request("http://localhost/api/voices/create", { method: "POST", body: data }));
    expect((await send()).status).toBe(400);
    expect(uploadAudio).not.toHaveBeenCalled();
    data.set("consent", CONSENT_VERSION);
    expect((await send()).status).toBe(201);
    const voice = await prisma.voice.findFirstOrThrow({ where: { orgId } });
    expect(await prisma.voiceConsent.findUnique({ where: { voiceId: voice.id } })).toMatchObject({
      userId: identity.userId,
      orgId,
      version: CONSENT_VERSION,
    });
    identity.orgId = "other";
    try {
      await expect(caller.voices.delete({ id: voice.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    } finally {
      identity.orgId = orgId;
    }
    await caller.voices.delete({ id: voice.id });
    const where = { key: voice.r2ObjectKey! };
    expect(await prisma.audioCleanup.findUnique({ where })).not.toBeNull();
    await prisma.audioCleanup.delete({ where });
  });
});
