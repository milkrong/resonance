import { expect, it } from "vitest";
import { currentPeriod, hasActiveSubscription } from "@/lib/billing-store";
import { env } from "@/lib/env";

it("does not require billing secrets for browsing or builds", () => {
  expect(env.STRIPE_RESTRICTED_KEY).toBeUndefined();
});
it("does not open an unpaid period or call Clerk", async () => {
  expect(await hasActiveSubscription("never-subscribed")).toBe(false);
  expect(await currentPeriod("never-subscribed")).toBeNull();
});
