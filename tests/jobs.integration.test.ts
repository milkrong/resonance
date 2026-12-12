import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.STRIPE_PRICE_ID = "price_local";
  process.env.STRIPE_RESTRICTED_KEY = "rk_test_mock";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_mock";
});

import { prisma } from "@/lib/db";
import { speechInput } from "@/features/text-to-speech/data/constants";
import { enqueue, cancelJob, claimJob, runJob } from "@/lib/jobs";
import { currentPeriod } from "@/lib/billing-store";

const url = process.env.TEST_DATABASE_URL;
if (
  url &&
  (!["localhost", "127.0.0.1"].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith("_test"))
)
  throw new Error("Use a local *_test database");
const orgId = "test-" + randomUUID();
const ctx = { orgId, userId: "test" };
const input = () => speechInput.parse({ requestId: randomUUID(), voiceId: orgId, text: " 👋你好 " });
const fakeAudio = { synthesize: async () => Buffer.from("wav"), upload: async () => {} };
describe.skipIf(!url)("PostgreSQL quotas and job leases", () => {
  beforeEach(async () => {
    await prisma.generationJob.deleteMany({ where: { orgId, usage: null } });
    await prisma.usageRecord.deleteMany({ where: { orgId } });
    await prisma.generationJob.deleteMany({ where: { orgId } });
    await prisma.usagePeriod.deleteMany({ where: { subscriptionId: orgId } });
    const start = new Date(Date.now() - 60000);
    const end = new Date(Date.now() + 3600000);
    await prisma.billingAccount.upsert({
      where: { orgId },
      create: { orgId, stripeCustomerId: orgId },
      update: { suspended: false },
    });
    const data = {
      orgId,
      priceId: "price_local",
      periodStart: start,
      periodEnd: end,
      status: "active",
      cancelAtPeriodEnd: false,
    };
    await prisma.subscription.upsert({
      where: { id: orgId },
      create: { id: orgId, ...data },
      update: data,
    });
    await prisma.usagePeriod.create({
      data: { subscriptionId: orgId, invoiceId: orgId, start, end, quota: 5 },
    });
    await prisma.voice.upsert({
      where: { id: orgId },
      create: {
        id: orgId,
        name: "Demo",
        variant: "CUSTOM",
        orgId,
        r2ObjectKey: "voices/orgs/" + orgId + "/voice",
      },
      update: { permissionExpiresAt: null },
    });
  });
  it("deduplicates simultaneous retries and prevents overbooking", async () => {
    const request = input();
    const [a, b] = await Promise.all([enqueue(ctx, request), enqueue(ctx, request)]);
    expect(a.jobId).toBe(b.jobId);
    await expect(enqueue(ctx, { ...request, text: "different" })).rejects.toThrow("REQUEST_CONFLICT");
    await expect(enqueue(ctx, input())).rejects.toThrow("QUOTA_EXCEEDED");
    expect(await currentPeriod(orgId)).toMatchObject({ reserved: 3, used: 0 });
    await expect(cancelJob("another", a.jobId)).rejects.toThrow();
    await cancelJob(orgId, a.jobId);
    expect(await currentPeriod(orgId)).toMatchObject({ reserved: 0, used: 0 });
  });
  it("settles exactly once and keeps the original period when renewal happens during work", async () => {
    const results = await Promise.allSettled([enqueue(ctx, input()), enqueue(ctx, input())]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const job = (await claimJob())!;
    expect(job.language).toBe("zh");
    await prisma.usagePeriod.update({ where: { invoiceId: orgId }, data: { end: new Date() } });
    await runJob(job, fakeAudio);
    await runJob(job, fakeAudio);
    expect(await prisma.usagePeriod.findUnique({ where: { invoiceId: orgId } })).toMatchObject({
      reserved: 0,
      used: 3,
    });
    expect(await prisma.generation.count({ where: { orgId } })).toBe(1);
  });
  it("fences expired workers and releases quota after three transient failures", async () => {
    const { jobId } = await enqueue(ctx, input());
    const stale = (await claimJob())!;
    await prisma.generationJob.update({ where: { id: jobId }, data: { leaseUntil: new Date(0) } });
    let job = (await claimJob())!;
    expect(job.attempts).toBe(2);
    await runJob(stale, fakeAudio);
    expect(await currentPeriod(orgId)).toMatchObject({ reserved: 3, used: 0 });
    const failing = {
      ...fakeAudio,
      upload: async () => {
        throw Error("temporary");
      },
    };
    await runJob(job, failing);
    await prisma.generationJob.update({ where: { id: jobId }, data: { availableAt: new Date(0) } });
    job = (await claimJob())!;
    await runJob(job, failing);
    expect(await prisma.generationJob.findUnique({ where: { id: jobId } })).toMatchObject({
      status: "FAILED",
    });
    expect(await currentPeriod(orgId)).toMatchObject({ reserved: 0, used: 0 });
  });
  it("rejects expired voice permissions at enqueue and on completion", async () => {
    await enqueue(ctx, input());
    const job = (await claimJob())!;
    await runJob(job, {
      ...fakeAudio,
      upload: async () => {
        await prisma.voice.update({ where: { id: orgId }, data: { permissionExpiresAt: new Date(0) } });
      },
    });
    expect(await currentPeriod(orgId)).toMatchObject({ reserved: 0, used: 0 });
    await expect(enqueue(ctx, input())).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("rejects foreign voices, suspended accounts and unpaid periods", async () => {
    await expect(enqueue(ctx, { ...input(), voiceId: "other" })).rejects.toThrow();
    await prisma.billingAccount.update({ where: { orgId }, data: { suspended: true } });
    await expect(enqueue(ctx, input())).rejects.toThrow("SUBSCRIPTION_REQUIRED");
    await prisma.billingAccount.update({ where: { orgId }, data: { suspended: false } });
    await prisma.usagePeriod.update({ where: { invoiceId: orgId }, data: { revoked: true } });
    await expect(enqueue(ctx, input())).rejects.toThrow("SUBSCRIPTION_REQUIRED");
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });
});
