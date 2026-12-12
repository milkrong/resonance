import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { billingConfigured, env } from "./env";

export async function lockOrganization(tx: Prisma.TransactionClient, orgId: string) {
  // Serialize checkout, subscription reconciliation and quota reservations per team.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${orgId}, 0))`;
}

export function currentPeriod(orgId: string, db: Prisma.TransactionClient = prisma, now = new Date()) {
  if (!billingConfigured()) return Promise.resolve(null);
  return db.usagePeriod.findFirst({
    where: {
      start: { lte: now },
      end: { gt: now },
      revoked: false,
      subscription: {
        orgId,
        status: "active",
        priceId: env.STRIPE_PRICE_ID,
        account: { suspended: false },
      },
    },
    orderBy: { start: "desc" },
  });
}

export async function hasActiveSubscription(orgId: string) {
  return Boolean(await currentPeriod(orgId));
}
