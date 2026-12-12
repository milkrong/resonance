import "dotenv/config";
import { assertDeploymentConfig, env } from "@/lib/env";
import { monthlyPrice, stripeClient } from "@/lib/stripe";

async function main() {
  assertDeploymentConfig();
  const price = await monthlyPrice();
  const portal = stripeClient().billingPortal.configurations;
  const configuration = env.STRIPE_PORTAL_CONFIGURATION
    ? await portal.retrieve(env.STRIPE_PORTAL_CONFIGURATION)
    : (await portal.list({ active: true, is_default: true, limit: 1 })).data[0];
  if (
    !configuration?.active ||
    !configuration.features.subscription_cancel.enabled ||
    configuration.features.subscription_cancel.mode !== "at_period_end" ||
    configuration.features.subscription_update.enabled ||
    !configuration.features.payment_method_update.enabled ||
    !configuration.features.invoice_history.enabled
  ) {
    throw new Error("请配置到期取消、更新支付方式及账单历史，并关闭切换套餐");
  }
  console.log("Stripe configuration verified", price, "quota", env.BILLING_MONTHLY_CHAR_LIMIT);
}
main().catch((error) => {
  console.error(error.type ? "Stripe 价格或客户门户检查失败" : error.message);
  process.exitCode = 1;
});
