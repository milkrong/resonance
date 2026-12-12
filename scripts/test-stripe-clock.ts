import "dotenv/config";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import Stripe from "stripe";

// Opt in with a dedicated restricted TEST key, never the application credential.
async function main() {
  const { STRIPE_CLOCK_TEST_KEY: key, STRIPE_PRICE_ID: price } = process.env;
  if (!key?.startsWith("rk_test_") || !price?.startsWith("price_")) {
    throw new Error("需要独立的 rk_test_ 测试密钥和月订阅测试价格");
  }
  const stripe = new Stripe(key, { timeout: 10_000 });
  const plan = await stripe.prices.retrieve(price);
  assert(
    !plan.livemode &&
      plan.active &&
      plan.recurring?.interval === "month" &&
      plan.recurring.interval_count === 1 &&
      plan.recurring.usage_type === "licensed" &&
      plan.unit_amount,
  );
  const clocks = stripe.testHelpers.testClocks;
  const clock = await clocks.create({
    frozen_time: Math.floor(Date.now() / 1000),
    name: "Resonance QA",
  });

  async function advance(time: number) {
    await clocks.advance(clock.id, { frozen_time: time });
    for (let i = 0; i < 90; i++) {
      const state = await clocks.retrieve(clock.id);
      if (state.status === "ready" && state.frozen_time >= time) return;
      if (state.status === "internal_failure") break;
      await sleep(2000);
    }
    throw new Error("测试时钟未成功推进");
  }

  try {
    const customer = await stripe.customers.create({ test_clock: clock.id, name: "Resonance QA" });
    const method = await stripe.paymentMethods.attach("pm_card_visa", { customer: customer.id });
    const subscription = await stripe.subscriptions.create({
      customer: customer.id,
      default_payment_method: method.id,
      items: [{ price, quantity: 1 }],
      payment_behavior: "error_if_incomplete",
    });
    assert.equal(subscription.status, "active");
    const boundary = subscription.items.data[0].current_period_end;
    await advance(boundary + 60);
    await advance(boundary + 7200);
    const renewed = await stripe.subscriptions.retrieve(subscription.id, { expand: ["latest_invoice"] });
    const invoice = renewed.latest_invoice;
    assert(invoice && typeof invoice !== "string" && invoice.status === "paid");
    assert.equal(invoice.billing_reason, "subscription_cycle");
    assert.equal(renewed.items.data[0].current_period_start, boundary);
    await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: true });
    await advance(renewed.items.data[0].current_period_end + 60);
    const canceled = await stripe.subscriptions.retrieve(subscription.id);
    assert.equal(canceled.status, "canceled");
    console.log("Stripe 测试通过，已验证首次付款、续费和到期取消");
  } finally {
    await clocks.del(clock.id);
  }
}
main().catch((error) => {
  console.error(error.type ? "Stripe 测试请求失败，请检查权限和测试环境" : error.message);
  process.exitCode = 1;
});
