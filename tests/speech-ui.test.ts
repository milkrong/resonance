import { afterEach, expect, test, vi } from "vitest";
import { quickActions } from "@/features/dashboard/data/quick-actions";
import { slidersForLanguage } from "@/features/text-to-speech/data/sliders";
import { generationGate, jobPhase } from "@/features/text-to-speech/data/generation";
import { speechInput } from "@/features/text-to-speech/data/constants";
import {
  audioFilename,
  editorDraft,
  readPending,
  savePending,
  speechScope,
  speechDraft,
} from "@/features/text-to-speech/data/session";
import { billingAction, formatMonthlyPrice, shouldSyncBilling } from "@/features/billing/data/plan";

afterEach(() => vi.unstubAllGlobals());

function withSessionStorage() {
  const items = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
    removeItem: (key: string) => items.delete(key),
  });
  return items;
}

test("quick actions provide a prompt without embedding speech in a URL", () => {
  for (const action of quickActions) {
    expect(action).not.toHaveProperty("href");
    expect(action.prompt.trim()).not.toBe("");
  }
});

test("dashboard drafts stay in the current organization and user session and clear after transfer", () => {
  withSessionStorage();
  const scope = speechScope("org-a", "user-a");
  expect(speechDraft.save(scope, "你好")).toBe(true);
  expect(speechDraft.read(speechScope("org-b", "user-a"))).toBeNull();
  expect(speechDraft.read(speechScope("org-a", "user-b"))).toBeNull();
  expect(speechDraft.read(scope)).toBe("你好");
  speechDraft.clear(scope);
  expect(speechDraft.read(scope)).toBeNull();
});

test("an unacknowledged request retains its UUID and exact options after reloading", () => {
  const items = withSessionStorage();
  const scope = speechScope("org-a", "user-a");
  const input = speechInput.parse({
    requestId: crypto.randomUUID(),
    text: "  Hi 世界  ",
    voiceId: "test",
    language: "en",
    topP: 0.17,
  });
  savePending(scope, { input });
  expect(readPending(scope)).toEqual({ input });
  expect(readPending(speechScope("org-b", "user-a"))).toBeNull();
  savePending(scope, { input, jobId: "job" });
  expect(readPending(scope)).toEqual({ input, jobId: "job" });
  savePending(scope, null);
  expect(readPending(scope)).toBeNull();
  expect(items.size).toBe(0);
});

test("corrupt or inaccessible storage cannot block rendering or leak a draft", () => {
  const items = withSessionStorage();
  savePending("scope", {
    input: speechInput.parse({
      requestId: crypto.randomUUID(),
      text: "Hello",
      voiceId: "test",
    }),
  });
  for (const key of items.keys()) items.set(key, "{");
  expect(readPending("scope")).toBeNull();
  vi.stubGlobal("sessionStorage", undefined);
  expect(speechDraft.save("scope", "Hello")).toBe(false);
  expect(speechDraft.read("scope")).toBeNull();
  expect(readPending("scope")).toBeNull();
});

test("the language controls only expose supported sliders and legal minima", () => {
  expect(slidersForLanguage("zh").map(({ id }) => id)).not.toContain("topK");
  expect(slidersForLanguage("en").map(({ id }) => id)).toContain("topK");
  for (const { id, min } of slidersForLanguage("en")) {
    expect(
      speechInput.safeParse({
        requestId: crypto.randomUUID(),
        text: "Hi",
        voiceId: "voice",
        [id]: min,
      }).success,
    ).toBe(true);
  }
});

test("Chinese filenames survive sanitization without forbidden characters or broken surrogate pairs", () => {
  expect(audioFilename("  你好，世界 / 朗读!  ")).toBe("你好-世界-朗读.wav");
  expect(audioFilename("🎵")).toBe("语音.wav");
  expect(audioFilename("𠮷".repeat(51))).toBe("𠮷".repeat(50) + ".wav");
});

test("monthly fees follow the actual plan currency and its minor units", () => {
  expect(formatMonthlyPrice({ unitAmount: 1299, currency: "usd" })).toContain("12.99");
  expect(formatMonthlyPrice({ unitAmount: 500, currency: "jpy" })).toContain("500");
  expect(formatMonthlyPrice(null)).toBeNull();
});

test("only configured admins can start checkout and existing subscriptions use the portal", () => {
  const plan = {
    configured: true,
    billingEnabled: true,
    canManage: true,
    hasActiveSubscription: false,
    hasCustomer: false,
    status: "none",
  };
  expect(billingAction(plan)).toBe("checkout");
  expect(billingAction({ ...plan, canManage: false })).toBeNull();
  expect(billingAction({ ...plan, configured: false })).toBeNull();
  expect(billingAction({ ...plan, billingEnabled: false })).toBeNull();
  expect(billingAction({ ...plan, hasCustomer: true, status: "past_due" })).toBe("portal");
  expect(billingAction({ ...plan, hasCustomer: true, hasActiveSubscription: true })).toBe("portal");
  expect(billingAction({ ...plan, hasCustomer: true, status: "canceled" })).toBe("checkout");
});

test("checkout return sync waits for server confirmation and stops on timeout or cancel", () => {
  expect(shouldSyncBilling("success", false, 1)).toBe(true);
  expect(shouldSyncBilling("success", true, 1)).toBe(false);
  expect(shouldSyncBilling("success", false, 100)).toBe(false);
  expect(shouldSyncBilling("portal", true, 1)).toBe(true);
  expect(shouldSyncBilling("portal", true, 100)).toBe(false);
  expect(shouldSyncBilling("cancel", false, 1)).toBe(false);
});

const activePlan = {
  canManage: true,
  configured: true,
  billingEnabled: true,
  generationEnabled: true,
  status: "active",
  hasActiveSubscription: true,
  hasCustomer: true,
  cancelAtPeriodEnd: false,
  periodEnd: null,
  price: null,
  quota: 100,
  used: 95,
  reserved: 3,
  remaining: 2,
};

test("generation validates the selected voice, trimmed code points and quota net of reservations", () => {
  expect(generationGate(activePlan, " 你🙂 ", true).action).toBe("generate");
  expect(generationGate(activePlan, "你🙂!", true).action).toBeNull();
  expect(generationGate(activePlan, " \t ", true).action).toBeNull();
  expect(generationGate(activePlan, "Hi", false).action).toBeNull();
  expect(generationGate({ ...activePlan, billingEnabled: false }, "Hi", true).action).toBe("generate");
  expect(generationGate({ ...activePlan, generationEnabled: false }, "Hi", true).action).toBeNull();
  expect(generationGate({ ...activePlan, remaining: 8000 }, "🙂".repeat(5001), true).action).toBeNull();
});

test("a missing subscription never triggers generation or a checkout for non-admins", () => {
  const plan = { ...activePlan, hasActiveSubscription: false, status: "none", hasCustomer: false };
  expect(generationGate(plan, "Hi", true).action).toBe("checkout");
  expect(generationGate({ ...plan, canManage: false }, "Hi", true).action).toBeNull();
  expect(generationGate({ ...plan, status: "past_due", hasCustomer: true }, "Hi", true).action).toBe(
    "portal",
  );
});

test("only an accepted, unfinished job keeps polling and terminal states unlock new submissions", () => {
  expect(jobPhase(undefined, false)).toBe("retry");
  expect(jobPhase(undefined, true)).toBe("checking");
  expect(jobPhase("PENDING", true)).toBe("queued");
  expect(jobPhase("PROCESSING", true)).toBe("running");
  for (const status of ["SUCCEEDED", "FAILED", "CANCELED"] as const) {
    expect(jobPhase(status, true)).toBe("finished");
  }
});

test("hosted billing roundtrip preserves all editor settings in this team only", () => {
  withSessionStorage();
  const scope = speechScope("team", "a");
  const form = {
    text: "世界",
    voiceId: "v",
    language: "en" as const,
    temperature: 0.9,
    topP: 0.8,
    topK: 1000,
    repetitionPenalty: 1.1,
  };
  expect(editorDraft.save(scope, form)).toBe(true);
  expect(editorDraft.read(scope)).toEqual(form);
  expect(editorDraft.read(speechScope("team", "b"))).toBeNull();
  editorDraft.clear(scope);
  expect(editorDraft.read(scope)).toBeNull();
});
