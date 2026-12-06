/**
 * Primes et aides enregistrées par l'entreprise (Agir Plus, CEE, MaPrimeRénov'…) : montant proposé,
 * traitement (avancée par l'entreprise ou perçue par le client), délai de versement et mentions.
 */
import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { withTenant } from "@/db";
import { primeTypes } from "@/db/schema";
import { assertCan } from "@/lib/permissions";
import type { PrimeTypeInput } from "@/lib/validation";
import { NotFoundError, type Ctx } from "./clients";

export async function listPrimeTypes(ctx: Ctx) {
  assertCan(ctx, "reglages.gerer");
  return withTenant(ctx.orgId, (tx) => tx.select().from(primeTypes).orderBy(asc(primeTypes.name)));
}

export async function savePrimeType(ctx: Ctx, input: PrimeTypeInput): Promise<{ id: string }> {
  assertCan(ctx, "reglages.gerer");
  const values = {
    name: input.name,
    label: input.label,
    payer: input.payer,
    defaultAmountCents: input.amountMode === "fixe" ? input.amount : null,
    defaultPercentBp: input.amountMode === "pourcentage" ? input.percent : null,
    treatment: input.treatment,
    paymentDelayDays: input.paymentDelayDays,
    mentions: input.mentions,
  };
  return withTenant(ctx.orgId, async (tx) => {
    if (input.id) {
      const updated = await tx.update(primeTypes).set(values).where(eq(primeTypes.id, input.id)).returning({ id: primeTypes.id });
      if (!updated.length) throw new NotFoundError("Prime introuvable");
      return { id: input.id };
    }
    const [row] = await tx.insert(primeTypes).values({ orgId: ctx.orgId, ...values }).returning({ id: primeTypes.id });
    return { id: row.id };
  });
}

/** Archiver plutôt que supprimer : les devis et factures qui l'utilisent gardent leur copie. */
export async function setPrimeTypeActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  assertCan(ctx, "reglages.gerer");
  await withTenant(ctx.orgId, async (tx) => {
    const updated = await tx.update(primeTypes).set({ active }).where(and(eq(primeTypes.id, id))).returning({ id: primeTypes.id });
    if (!updated.length) throw new NotFoundError("Prime introuvable");
  });
}
