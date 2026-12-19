"use server";

import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/session";
import { requestOrigin } from "@/lib/origin";
import { BillingError, billingPortalUrl } from "@/server/billing";

/** Espace client Stripe : factures, carte ou IBAN, changement de formule, résiliation. */
export async function billingPortalAction(): Promise<void> {
  const session = await requirePermission("reglages.gerer");
  let url: string;
  try {
    url = await billingPortalUrl(session.orgId, await requestOrigin());
  } catch (e) {
    if (e instanceof BillingError) redirect(`/reglages/abonnement?erreur=${encodeURIComponent(e.message)}`);
    throw e;
  }
  redirect(url);
}
