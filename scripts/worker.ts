import "dotenv/config";
import { setTimeout as sleep } from "node:timers/promises";
import { prisma } from "@/lib/db";
import { billingConfigured } from "@/lib/env";
import { claimJob, runJob } from "@/lib/jobs";
import { cleanupNextAudio, jobAudio } from "@/lib/job-audio";
import { processNextEvent, reconcileNextAccount } from "@/lib/stripe-events";

const shutdown = new AbortController();
process.once("SIGTERM", () => shutdown.abort());
process.once("SIGINT", () => shutdown.abort());

async function loop(name: string, task: () => Promise<boolean>, idleMs: number) {
  while (!shutdown.signal.aborted) {
    try {
      if (await task()) continue;
    } catch {
      console.error("Worker task failed", name);
    }
    await sleep(idleMs, undefined, { signal: shutdown.signal }).catch(() => {});
  }
}

async function generate() {
  const job = await claimJob();
  if (!job) return false;
  await runJob(job, jobAudio);
  return true;
}

async function main() {
  if (!billingConfigured()) console.warn("Stripe not configured, billing event processing disabled");
  await prisma.$connect();
  await Promise.all([
    loop("generation", generate, 1200),
    loop("cleanup", cleanupNextAudio, 30_000),
    ...(billingConfigured()
      ? [loop("stripe", processNextEvent, 1500), loop("reconcile", reconcileNextAccount, 60_000)]
      : []),
  ]);
}

main()
  .catch(() => {
    console.error("Worker startup failed");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
