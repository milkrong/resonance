-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'CANCELED');

-- CreateEnum
CREATE TYPE "UsageState" AS ENUM ('RESERVED', 'CONSUMED', 'RELEASED');

-- AlterTable
ALTER TABLE "Generation" ADD COLUMN     "language" TEXT,
ADD COLUMN     "model" TEXT;

-- CreateTable
CREATE TABLE "BillingAccount" (
    "orgId" TEXT NOT NULL,
    "stripeCustomerId" TEXT NOT NULL,
    "checkoutId" TEXT,
    "suspended" BOOLEAN NOT NULL DEFAULT false,
    "lastReconciledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingAccount_pkey" PRIMARY KEY ("orgId")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "priceId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "cancelAtPeriodEnd" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsagePeriod" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "start" TIMESTAMP(3) NOT NULL,
    "end" TIMESTAMP(3) NOT NULL,
    "quota" INTEGER NOT NULL,
    "reserved" INTEGER NOT NULL DEFAULT 0,
    "used" INTEGER NOT NULL DEFAULT 0,
    "revoked" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "UsagePeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsageRecord" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "chars" INTEGER NOT NULL,
    "state" "UsageState" NOT NULL DEFAULT 'RESERVED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UsageRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GenerationJob" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "voiceId" TEXT NOT NULL,
    "voiceName" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "temperature" DOUBLE PRECISION NOT NULL,
    "topP" DOUBLE PRECISION NOT NULL,
    "topK" INTEGER NOT NULL,
    "repetitionPenalty" DOUBLE PRECISION NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "generationId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GenerationJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "objectId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "error" TEXT,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VoiceConsent" (
    "voiceId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VoiceConsent_pkey" PRIMARY KEY ("voiceId")
);

-- CreateTable
CREATE TABLE "AudioCleanup" (
    "key" TEXT NOT NULL,
    "availableAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AudioCleanup_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "BillingAccount_stripeCustomerId_key" ON "BillingAccount"("stripeCustomerId");

-- CreateIndex
CREATE INDEX "BillingAccount_lastReconciledAt_idx" ON "BillingAccount"("lastReconciledAt");

-- CreateIndex
CREATE INDEX "Subscription_orgId_periodEnd_idx" ON "Subscription"("orgId", "periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "UsagePeriod_invoiceId_key" ON "UsagePeriod"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "UsagePeriod_subscriptionId_start_key" ON "UsagePeriod"("subscriptionId", "start");

-- CreateIndex
CREATE UNIQUE INDEX "UsageRecord_jobId_key" ON "UsageRecord"("jobId");

-- CreateIndex
CREATE INDEX "UsageRecord_orgId_createdAt_id_idx" ON "UsageRecord"("orgId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "UsageRecord_periodId_idx" ON "UsageRecord"("periodId");

-- CreateIndex
CREATE UNIQUE INDEX "GenerationJob_generationId_key" ON "GenerationJob"("generationId");

-- CreateIndex
CREATE INDEX "GenerationJob_status_availableAt_idx" ON "GenerationJob"("status", "availableAt");

-- CreateIndex
CREATE INDEX "GenerationJob_status_leaseUntil_idx" ON "GenerationJob"("status", "leaseUntil");

-- CreateIndex
CREATE INDEX "GenerationJob_orgId_createdAt_idx" ON "GenerationJob"("orgId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "GenerationJob_orgId_requestId_key" ON "GenerationJob"("orgId", "requestId");

-- CreateIndex
CREATE INDEX "WebhookEvent_processedAt_availableAt_idx" ON "WebhookEvent"("processedAt", "availableAt");

-- CreateIndex
CREATE INDEX "WebhookEvent_invoiceId_idx" ON "WebhookEvent"("invoiceId");

-- CreateIndex
CREATE INDEX "VoiceConsent_orgId_createdAt_idx" ON "VoiceConsent"("orgId", "createdAt");

-- CreateIndex
CREATE INDEX "AudioCleanup_availableAt_idx" ON "AudioCleanup"("availableAt");

-- CreateIndex
CREATE INDEX "Generation_orgId_createdAt_id_idx" ON "Generation"("orgId", "createdAt", "id");

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "BillingAccount"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsagePeriod" ADD CONSTRAINT "UsagePeriod_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsageRecord" ADD CONSTRAINT "UsageRecord_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "UsagePeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsageRecord" ADD CONSTRAINT "UsageRecord_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "GenerationJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_generationId_fkey" FOREIGN KEY ("generationId") REFERENCES "Generation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Protect quota even when the worker and multiple app instances overlap.
ALTER TABLE "UsagePeriod" ADD CONSTRAINT "valid_balance"
  CHECK ("quota" > 0 AND "used" >= 0 AND "reserved" >= 0
         AND "used" + "reserved" <= "quota" AND "end" > "start");
ALTER TABLE "UsageRecord" ADD CONSTRAINT "positive_usage" CHECK ("chars" > 0);
