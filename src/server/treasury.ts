/**
 * Trésorerie prévisionnelle (lot I) : rien n'est relié à la banque.
 * Point de départ = solde saisi par l'utilisateur ; l'application ajoute ce qu'elle connaît.
 */
import { and, asc, eq, gt, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { withTenant } from "@/db";
import { cashEntries, cashItems, clients, companySettings, documentPayments, documents, maintenanceContracts, organizations, purchaseInvoices, suppliers, taxRates } from "@/db/schema";
import { assertCan } from "@/lib/permissions";
import { addDays, localDate } from "@/lib/dates";
import { addMonths } from "@/lib/fluids";
import { contractBillings, occurrences, project, type CashFlow } from "@/lib/treasury";
import type { CashBalanceInput, CashItemInput } from "@/lib/validation";
import { NotFoundError, type Ctx } from "./clients";
import { effectiveEnd } from "./contracts";

export const HORIZON_WEEKS = 13;

export async function getTreasury(ctx: Ctx) {
  assertCan(ctx, "tresorerie.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [org] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    const today = localDate(org?.tz ?? "Europe/Paris");
    const until = addDays(today, HORIZON_WEEKS * 7 + 7);
    const [s] = await tx
      .select({ balance: companySettings.cashBalanceCents, on: companySettings.cashBalanceOn, terms: companySettings.paymentTermsDays })
      .from(companySettings)
      .where(eq(companySettings.orgId, ctx.orgId));
    const balanceOn = s?.on ?? null;
    const terms = s?.terms ?? 30;

    // Ce qui s'est passé depuis le solde saisi (connu de l'application).
    let sinceIn = 0;
    let sinceOut = 0;
    if (balanceOn) {
      const [a] = await tx
        .select({ total: sql<number>`coalesce(sum(${documentPayments.amountCents}), 0)::int` })
        .from(documentPayments)
        .where(and(isNull(documentPayments.deletedAt), isNull(documentPayments.cancelledAt), gt(documentPayments.paidOn, balanceOn), sql`${documentPayments.paidOn} <= ${today}`));
      const [b] = await tx
        .select({ total: sql<number>`coalesce(sum(${purchaseInvoices.totalTtcCents}), 0)::int` })
        .from(purchaseInvoices)
        .where(and(isNull(purchaseInvoices.deletedAt), gt(purchaseInvoices.paidOn, balanceOn), sql`${purchaseInvoices.paidOn} <= ${today}`));
      // Entrées hors vente (apport, prêt, subvention…) non annulées.
      const [e] = await tx
        .select({ total: sql<number>`coalesce(sum(${cashEntries.amountCents}), 0)::int` })
        .from(cashEntries)
        .where(and(isNull(cashEntries.deletedAt), isNull(cashEntries.cancelledAt), gt(cashEntries.receivedOn, balanceOn), sql`${cashEntries.receivedOn} <= ${today}`));
      sinceIn = (a?.total ?? 0) + (e?.total ?? 0);
      sinceOut = b?.total ?? 0;
    }
    const estimatedTodayCents = (s?.balance ?? 0) + sinceIn - sinceOut;

    // À encaisser : factures et acomptes émis, non soldés (à l'échéance).
    const receivables = await tx
      .select({
        id: documents.id,
        number: documents.number,
        clientName: clients.displayName,
        dueDate: documents.dueDate,
        issueDate: documents.issueDate,
        // Part du client (hors primes attendues) et part des primes avancées, encaissées à des dates différentes.
        restCents: sql<number>`greatest(${documents.totalTtcCents} - ${documents.creditedCents} - ${documents.deductionCents} - ${documents.primeCents} - (${documents.paidCents} - ${documents.primePaidCents}), 0)::int`,
        primeRestCents: sql<number>`greatest(${documents.primeCents} - ${documents.primePaidCents}, 0)::int`,
        primeDelayDays: sql<number>`coalesce((select max(o.delay_days) from document_options o where o.document_id = ${documents.id} and o.kind = 'prime' and o.effect = 'net_a_payer'), 60)::int`,
        primePayer: sql<string | null>`(select string_agg(distinct o.payer, ', ') from document_options o where o.document_id = ${documents.id} and o.kind = 'prime' and o.effect = 'net_a_payer')`,
      })
      .from(documents)
      .innerJoin(clients, eq(clients.id, documents.clientId))
      .where(
        and(
          isNull(documents.deletedAt),
          ne(documents.status, "brouillon"),
          sql`${documents.type} in ('facture', 'acompte')`,
          sql`${documents.totalTtcCents} - ${documents.creditedCents} - ${documents.deductionCents} - ${documents.paidCents} > 0`,
        ),
      )
      .orderBy(asc(documents.dueDate));

    // Factures de contrat préparées mais pas encore émises.
    const contractDrafts = await tx
      .select({ id: documents.id, clientName: clients.displayName, ttc: documents.totalTtcCents })
      .from(documents)
      .innerJoin(clients, eq(clients.id, documents.clientId))
      .where(and(isNull(documents.deletedAt), eq(documents.status, "brouillon"), eq(documents.type, "facture"), isNotNull(documents.contractId)));

    // À payer : factures d'achat non réglées.
    const payables = await tx
      .select({
        id: purchaseInvoices.id,
        number: purchaseInvoices.supplierNumber,
        supplierName: suppliers.name,
        dueDate: purchaseInvoices.dueDate,
        invoiceDate: purchaseInvoices.invoiceDate,
        ttcCents: purchaseInvoices.totalTtcCents,
      })
      .from(purchaseInvoices)
      .innerJoin(suppliers, eq(suppliers.id, purchaseInvoices.supplierId))
      .where(and(isNull(purchaseInvoices.deletedAt), isNull(purchaseInvoices.paidOn)))
      .orderBy(asc(purchaseInvoices.dueDate));

    // Contrats d'entretien facturés périodiquement.
    const contracts = await tx
      .select({
        id: maintenanceContracts.id,
        title: maintenanceContracts.title,
        clientName: clients.displayName,
        priceCents: maintenanceContracts.priceCents,
        nextInvoiceOn: maintenanceContracts.nextInvoiceOn,
        billEveryMonths: maintenanceContracts.billEveryMonths,
        endOn: maintenanceContracts.endOn,
        tacitRenewal: maintenanceContracts.tacitRenewal,
        rateBp: taxRates.rateBp,
      })
      .from(maintenanceContracts)
      .innerJoin(clients, eq(clients.id, maintenanceContracts.clientId))
      .leftJoin(taxRates, eq(taxRates.id, maintenanceContracts.taxRateId))
      .where(and(isNull(maintenanceContracts.deletedAt), eq(maintenanceContracts.status, "actif"), eq(maintenanceContracts.billing, "periodique")));
    const [defaultRate] = await tx.select({ bp: taxRates.rateBp }).from(taxRates).where(and(eq(taxRates.isDefault, true), eq(taxRates.active, true)));

    const items = await tx.select().from(cashItems).where(and(isNull(cashItems.deletedAt), eq(cashItems.active, true))).orderBy(asc(cashItems.nextOn));

    const flows: CashFlow[] = [];
    for (const r of receivables) {
      const on = r.dueDate ?? r.issueDate ?? today;
      if (r.restCents > 0) flows.push({ on, amountCents: r.restCents, label: `${r.number} · ${r.clientName}`, kind: "facture", href: `/documents/${r.id}`, late: on < today });
      if (r.primeRestCents > 0) {
        const primeOn = addDays(r.issueDate ?? today, r.primeDelayDays);
        flows.push({
          on: primeOn,
          amountCents: r.primeRestCents,
          label: `Prime ${r.primePayer ? `${r.primePayer} ` : ""}· ${r.number}`,
          kind: "facture",
          href: `/documents/${r.id}`,
          late: primeOn < today,
        });
      }
    }
    for (const d of contractDrafts) {
      flows.push({ on: addDays(today, terms), amountCents: d.ttc, label: `Facture de contrat à valider · ${d.clientName}`, kind: "contrat", href: `/documents/${d.id}` });
    }
    for (const p of payables) {
      const on = p.dueDate ?? p.invoiceDate;
      flows.push({ on, amountCents: -p.ttcCents, label: `${p.supplierName} · ${p.number}`, kind: "achat", href: `/factures-achat/${p.id}`, late: on < today });
    }
    for (const c of contracts) {
      const end = effectiveEnd({ endOn: c.endOn, tacitRenewal: c.tacitRenewal }, today);
      const ttc = Math.round((c.priceCents * (10000 + (c.rateBp ?? defaultRate?.bp ?? 0))) / 10000);
      for (const billed of contractBillings(c, until)) {
        if (end && billed > end) break;
        flows.push({ on: addDays(billed < today ? today : billed, terms), amountCents: ttc, label: `${c.title} · ${c.clientName}`, kind: "contrat", href: `/contrats/${c.id}` });
      }
    }
    for (const it of items) {
      for (const o of occurrences(it, today, until)) {
        flows.push({ on: o.on, amountCents: it.direction === "entree" ? it.amountCents : -it.amountCents, label: it.label, kind: "prevision", late: o.late });
      }
    }
    const { weeks, lowest } = project({ startCents: estimatedTodayCents, today, weeks: HORIZON_WEEKS, flows });
    return {
      today,
      balance: s?.balance ?? null,
      balanceOn,
      sinceIn,
      sinceOut,
      estimatedTodayCents,
      weeks,
      lowest,
      endCents: weeks.at(-1)?.balanceCents ?? estimatedTodayCents,
      receivables: receivables.map((r) => ({ ...r, restCents: r.restCents + r.primeRestCents, late: !!r.dueDate && r.dueDate < today && r.restCents > 0 })),
      payables: payables.map((p) => ({ ...p, late: (p.dueDate ?? p.invoiceDate) < today })),
      items,
    };
  });
}

export type Treasury = Awaited<ReturnType<typeof getTreasury>>;

export async function updateCashBalance(ctx: Ctx, input: CashBalanceInput): Promise<void> {
  assertCan(ctx, "tresorerie.gerer");
  await withTenant(ctx.orgId, (tx) =>
    tx.update(companySettings).set({ cashBalanceCents: input.balanceCents, cashBalanceOn: input.on }).where(eq(companySettings.orgId, ctx.orgId)),
  );
}

export async function saveCashItem(ctx: Ctx, input: CashItemInput & { id: string }): Promise<void> {
  assertCan(ctx, "tresorerie.gerer");
  const values = { label: input.label, direction: input.direction, amountCents: input.amountCents, nextOn: input.nextOn, everyMonths: input.everyMonths };
  await withTenant(ctx.orgId, (tx) =>
    tx
      .insert(cashItems)
      .values({ id: input.id, orgId: ctx.orgId, createdBy: ctx.userId, ...values })
      .onConflictDoUpdate({ target: cashItems.id, set: { ...values, active: true, deletedAt: null } }),
  );
}

export async function deleteCashItem(ctx: Ctx, id: string): Promise<void> {
  assertCan(ctx, "tresorerie.gerer");
  await withTenant(ctx.orgId, (tx) => tx.update(cashItems).set({ deletedAt: new Date() }).where(eq(cashItems.id, id)));
}

/** Échéance passée sur le compte : la suivante (récurrent) ou fin (ponctuel). */
export async function markCashItemDone(ctx: Ctx, id: string): Promise<void> {
  assertCan(ctx, "tresorerie.gerer");
  await withTenant(ctx.orgId, async (tx) => {
    const [it] = await tx.select().from(cashItems).where(and(eq(cashItems.id, id), isNull(cashItems.deletedAt)));
    if (!it) throw new NotFoundError("Prévision introuvable");
    if (it.everyMonths) await tx.update(cashItems).set({ nextOn: addMonths(it.nextOn, it.everyMonths) }).where(eq(cashItems.id, id));
    else await tx.update(cashItems).set({ active: false }).where(eq(cashItems.id, id));
  });
}

/** Prévision de sortie à régler par une dépense réelle (pré-remplissage du formulaire). */
export async function cashItemForExpense(ctx: Ctx, id: string) {
  assertCan(ctx, "tresorerie.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [it] = await tx
      .select({ id: cashItems.id, label: cashItems.label, amountCents: cashItems.amountCents, nextOn: cashItems.nextOn, direction: cashItems.direction })
      .from(cashItems)
      .where(and(eq(cashItems.id, id), isNull(cashItems.deletedAt), eq(cashItems.active, true)));
    return it && it.direction === "sortie" ? it : null;
  });
}
