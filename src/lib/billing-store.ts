import "server-only";
import { clerkClient } from "@clerk/nextjs/server";

/**
 * Per-organization billing state.
 *
 * Creem has no external-customer lookup, so we persist the mapping from a Clerk
 * organization to its Creem customer/subscription on the organization's
 * `privateMetadata`. The Creem webhook (`/api/webhooks/creem`) keeps it in sync.
 */
export type OrgBilling = {
  creemCustomerId: string | null;
  creemSubscriptionId: string | null;
  status:
    | "active"
    | "trialing"
    | "canceled"
    | "expired"
    | "paused"
    | "none";
  currentPeriodEnd: string | null;
};

const EMPTY_BILLING: OrgBilling = {
  creemCustomerId: null,
  creemSubscriptionId: null,
  status: "none",
  currentPeriodEnd: null,
};

const ACTIVE_STATUSES: OrgBilling["status"][] = ["active", "trialing"];

export async function getOrgBilling(orgId: string): Promise<OrgBilling> {
  const client = await clerkClient();
  const org = await client.organizations.getOrganization({
    organizationId: orgId,
  });
  const billing = org.privateMetadata?.creem as Partial<OrgBilling> | undefined;
  return { ...EMPTY_BILLING, ...billing };
}

export async function setOrgBilling(
  orgId: string,
  billing: Partial<OrgBilling>
): Promise<void> {
  const client = await clerkClient();
  const current = await getOrgBilling(orgId);
  await client.organizations.updateOrganizationMetadata(orgId, {
    privateMetadata: { creem: { ...current, ...billing } },
  });
}

export function isBillingActive(billing: OrgBilling): boolean {
  return ACTIVE_STATUSES.includes(billing.status);
}

/** Convenience helper for subscription gating. */
export async function hasActiveSubscription(orgId: string): Promise<boolean> {
  try {
    return isBillingActive(await getOrgBilling(orgId));
  } catch {
    return false;
  }
}
