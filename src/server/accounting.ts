/**
 * Espace comptable (lot J) : journaux, TVA, pointage des règlements, exports FEC et CSV.
 * Lecture seule sur les documents ; seuls les codes auxiliaires, le pointage et le plan
 * comptable sont enregistrés.
 */
import { and, asc, between, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { withTenant, type Tx } from "@/db";
import { clients, companySettings, documentLines, documentPayments, documents, organizations, purchaseInvoices, suppliers, taxRates } from "@/db/schema";
import { assertCan } from "@/lib/permissions";
import { localDate } from "@/lib/dates";
import {
  accountingSettings,
  applyLettering,
  clientPaymentEntry,
  fecFileName,
  fiscalYear,
  purchaseEntry,
  salesEntry,
  supplierPaymentEntry,
  toFec,
  type AccountingSettings,
  type Entry,
  type PurchaseCategory,
  type SalesDoc,
} from "@/lib/accounting";
import { NotFoundError, type Ctx } from "./clients";

export type Period = { from: string; to: string };

async function orgInfo(tx: Tx, orgId: string) {
  const [org] = await tx.select({ tz: organizations.timezone, siret: organizations.siret, name: organizations.name }).from(organizations).where(eq(organizations.id, orgId));
  const [s] = await tx.select({ accounting: companySettings.accounting, vatOnDebits: companySettings.vatOnDebits, vatRegime: companySettings.vatRegime }).from(companySettings).where(eq(companySettings.orgId, orgId));
  return { tz: org?.tz ?? "Europe/Paris", siret: org?.siret ?? null, name: org?.name ?? "", settings: accountingSettings(s?.accounting), vatOnDebits: s?.vatOnDebits ?? false, vatRegime: s?.vatRegime ?? "reel" };
}

/** Attribue un code auxiliaire (C0001, F0001…) aux clients et fournisseurs qui n'en ont pas. */
async function ensureCodes(tx: Tx, orgId: string, table: "clients" | "suppliers", ids: string[]) {
  if (!ids.length) return;
  const t = table === "clients" ? clients : suppliers;
  const prefix = table === "clients" ? "C" : "F";
  const missing = await tx.select({ id: t.id }).from(t).where(and(inArray(t.id, ids), isNull(t.accountCode))).orderBy(asc(t.createdAt));
  if (!missing.length) return;
  const [{ max }] = await tx
    .select({ max: sql<number>`coalesce(max(nullif(regexp_replace(${t.accountCode}, '[^0-9]', '', 'g'), '')::int), 0)::int` })
    .from(t)
    .where(eq(t.orgId, orgId));
  let n = max;
  for (const m of missing) {
    n += 1;
    await tx.update(t).set({ accountCode: `${prefix}${String(n).padStart(4, "0")}` }).where(eq(t.id, m.id));
  }
}

/** Toutes les écritures d'une période (ventes, achats, règlements). */
async function loadEntries(tx: Tx, orgId: string, p: Period, s: AccountingSettings, tz: string) {
  const docs = await tx
    .select({
      id: documents.id,
      type: documents.type,
      number: documents.number,
      issueDate: documents.issueDate,
      finalizedAt: documents.finalizedAt,
      sourceId: documents.sourceId,
      totalHtCents: documents.totalHtCents,
      totalTaxCents: documents.totalTaxCents,
      totalTtcCents: documents.totalTtcCents,
      deductionCents: documents.deductionCents,
      paidCents: documents.paidCents,
      creditedCents: documents.creditedCents,
      clientId: documents.clientId,
    })
    .from(documents)
    // Les documents repris d'un ancien logiciel y sont déjà comptabilisés : jamais exportés une seconde fois.
    .where(and(isNull(documents.deletedAt), isNull(documents.importedAt), ne(documents.status, "brouillon"), inArray(documents.type, ["facture", "acompte", "avoir"]), between(documents.issueDate, p.from, p.to)))
    .orderBy(asc(documents.issueDate), asc(documents.number));
  const payments = await tx
    .select({
      id: documentPayments.id,
      documentId: documentPayments.documentId,
      paidOn: documentPayments.paidOn,
      amountCents: documentPayments.amountCents,
      method: documentPayments.method,
      reference: documentPayments.reference,
      createdAt: documentPayments.createdAt,
      bankCheckedOn: documentPayments.bankCheckedOn,
      cancelledOn: documentPayments.cancelledOn,
      cancelledAt: documentPayments.cancelledAt,
      cancelReason: documentPayments.cancelReason,
      number: documents.number,
      clientId: documents.clientId,
    })
    .from(documentPayments)
    .innerJoin(documents, eq(documents.id, documentPayments.documentId))
    .where(and(isNull(documentPayments.deletedAt), isNull(documents.deletedAt), between(documentPayments.paidOn, p.from, p.to)))
    .orderBy(asc(documentPayments.paidOn));
  // Règlements annulés pendant la période : écriture inverse à la date d'annulation.
  const cancellations = await tx
    .select({
      id: documentPayments.id,
      documentId: documentPayments.documentId,
      amountCents: documentPayments.amountCents,
      method: documentPayments.method,
      cancelledOn: documentPayments.cancelledOn,
      cancelledAt: documentPayments.cancelledAt,
      number: documents.number,
      clientId: documents.clientId,
    })
    .from(documentPayments)
    .innerJoin(documents, eq(documents.id, documentPayments.documentId))
    .where(and(isNull(documentPayments.deletedAt), isNull(documents.deletedAt), isNotNull(documentPayments.cancelledOn), between(documentPayments.cancelledOn, p.from, p.to)));
  const purchases = await tx
    .select()
    .from(purchaseInvoices)
    .where(and(isNull(purchaseInvoices.deletedAt), between(purchaseInvoices.invoiceDate, p.from, p.to)))
    .orderBy(asc(purchaseInvoices.invoiceDate));
  const paidPurchases = await tx
    .select()
    .from(purchaseInvoices)
    .where(and(isNull(purchaseInvoices.deletedAt), isNotNull(purchaseInvoices.paidOn), between(purchaseInvoices.paidOn, p.from, p.to)))
    .orderBy(asc(purchaseInvoices.paidOn));

  const clientIds = [...new Set([...docs.map((d) => d.clientId), ...payments.map((x) => x.clientId), ...cancellations.map((x) => x.clientId)])];
  const supplierIds = [...new Set([...purchases, ...paidPurchases].map((x) => x.supplierId))];
  await ensureCodes(tx, orgId, "clients", clientIds);
  await ensureCodes(tx, orgId, "suppliers", supplierIds);
  const clientRows = clientIds.length ? await tx.select({ id: clients.id, code: clients.accountCode, name: clients.displayName }).from(clients).where(inArray(clients.id, clientIds)) : [];
  const supplierRows = supplierIds.length ? await tx.select({ id: suppliers.id, code: suppliers.accountCode, name: suppliers.name }).from(suppliers).where(inArray(suppliers.id, supplierIds)) : [];
  const client = new Map(clientRows.map((c) => [c.id, { code: c.code!, name: c.name }]));
  const supplier = new Map(supplierRows.map((c) => [c.id, { code: c.code!, name: c.name }]));

  const lines = docs.length
    ? await tx
        .select({ documentId: documentLines.documentId, kind: documentLines.kind, itemKind: documentLines.itemKind, totalHtCents: documentLines.totalHtCents, taxRateBp: documentLines.taxRateBp })
        .from(documentLines)
        .where(inArray(documentLines.documentId, docs.map((d) => d.id)))
    : [];
  const linesOf = new Map<string, SalesDoc["lines"]>();
  for (const l of lines) linesOf.set(l.documentId, [...(linesOf.get(l.documentId) ?? []), { kind: l.kind, itemKind: l.itemKind, totalHtCents: l.totalHtCents, taxRateBp: l.taxRateBp }]);

  const day = (d: Date | null, fallback: string) => (d ? localDate(tz, d) : fallback);
  const entries: Entry[] = [];
  const salesDocs = docs.map((d) => ({
    id: d.id,
    type: d.type as SalesDoc["type"],
    number: d.number!,
    issueDate: d.issueDate!,
    validDate: day(d.finalizedAt, d.issueDate!),
    sourceId: d.sourceId,
    totalHtCents: d.totalHtCents,
    totalTaxCents: d.totalTaxCents,
    totalTtcCents: d.totalTtcCents,
    deductionCents: d.deductionCents,
    client: client.get(d.clientId)!,
    lines: linesOf.get(d.id) ?? [],
  }));
  for (const d of salesDocs) entries.push(salesEntry(d, s));
  for (const pi of purchases) {
    entries.push(
      purchaseEntry(
        { id: pi.id, number: pi.supplierNumber, invoiceDate: pi.invoiceDate, validDate: day(pi.createdAt, pi.invoiceDate), category: pi.category as PurchaseCategory, totalHtCents: pi.totalHtCents, totalTaxCents: pi.totalTaxCents, totalTtcCents: pi.totalTtcCents, supplier: supplier.get(pi.supplierId)! },
        s,
      ),
    );
  }
  for (const pay of payments) {
    entries.push(clientPaymentEntry({ id: pay.id, documentId: pay.documentId, documentNumber: pay.number ?? "", paidOn: pay.paidOn, validDate: day(pay.createdAt, pay.paidOn), amountCents: pay.amountCents, method: pay.method, client: client.get(pay.clientId)! }, s));
  }
  for (const c of cancellations) {
    const e = clientPaymentEntry({ id: c.id, documentId: c.documentId, documentNumber: c.number ?? "", paidOn: c.cancelledOn!, validDate: day(c.cancelledAt, c.cancelledOn!), amountCents: c.amountCents, method: c.method, client: client.get(c.clientId)! }, s);
    e.label = e.label.replace(/^Règlement/, "Annulation règlement");
    for (const l of e.lines) [l.debit, l.credit] = [l.credit, l.debit];
    entries.push(e);
  }
  for (const pi of paidPurchases) {
    entries.push(supplierPaymentEntry({ id: pi.id, number: pi.supplierNumber, paidOn: pi.paidOn!, validDate: pi.paidOn!, amountCents: pi.totalTtcCents, method: pi.paymentMethod, supplier: supplier.get(pi.supplierId)! }, s));
  }
  applyLettering(entries);
  return { entries, salesDocs, docs, payments, cancellations, purchases, paidPurchases, client, supplier };
}

export async function accountingSettingsFor(ctx: Ctx): Promise<AccountingSettings> {
  assertCan(ctx, "compta.acces");
  return withTenant(ctx.orgId, async (tx) => (await orgInfo(tx, ctx.orgId)).settings);
}

export async function updateAccountingSettings(ctx: Ctx, settings: AccountingSettings): Promise<void> {
  assertCan(ctx, "compta.acces");
  await withTenant(ctx.orgId, (tx) => tx.update(companySettings).set({ accounting: settings }).where(eq(companySettings.orgId, ctx.orgId)));
}

/** Journaux et récapitulatifs d'une période (affichage). */
export async function accountingPeriod(ctx: Ctx, period: Period) {
  assertCan(ctx, "compta.acces");
  return withTenant(ctx.orgId, async (tx) => {
    const info = await orgInfo(tx, ctx.orgId);
    const data = await loadEntries(tx, ctx.orgId, period, info.settings, info.tz);
    const today = localDate(info.tz);

    // TVA collectée sur les factures émises (par taux) et sur les encaissements de la période.
    const collected = new Map<number, { base: number; vat: number }>();
    for (const d of data.salesDocs) {
      const sign = d.type === "avoir" ? -1 : 1;
      const bases = new Map<number, number>();
      for (const l of d.lines) if (l.kind !== "section") bases.set(l.taxRateBp, (bases.get(l.taxRateBp) ?? 0) + l.totalHtCents);
      for (const [bp, base] of bases) {
        const cur = collected.get(bp) ?? { base: 0, vat: 0 };
        cur.base += sign * base;
        cur.vat += sign * Math.round((base * bp) / 10000);
        collected.set(bp, cur);
      }
    }
    // Encaissements : la TVA de chaque règlement au prorata de la facture réglée.
    const paidDocIds = [...new Set([...data.payments, ...data.cancellations].map((p) => p.documentId))];
    const paidDocs = paidDocIds.length
      ? await tx.select({ id: documents.id, ttc: documents.totalTtcCents }).from(documents).where(inArray(documents.id, paidDocIds))
      : [];
    const paidLines = paidDocIds.length
      ? await tx.select({ documentId: documentLines.documentId, kind: documentLines.kind, ht: documentLines.totalHtCents, bp: documentLines.taxRateBp }).from(documentLines).where(inArray(documentLines.documentId, paidDocIds))
      : [];
    const onPayments = new Map<number, { base: number; vat: number }>();
    const movements = [
      ...data.payments.map((p) => ({ documentId: p.documentId, amountCents: p.amountCents })),
      ...data.cancellations.map((c) => ({ documentId: c.documentId, amountCents: -c.amountCents })),
    ];
    for (const pay of movements) {
      const ttc = paidDocs.find((d) => d.id === pay.documentId)?.ttc ?? 0;
      if (ttc <= 0) continue;
      const ratio = pay.amountCents / ttc;
      const bases = new Map<number, number>();
      for (const l of paidLines) if (l.documentId === pay.documentId && l.kind !== "section") bases.set(l.bp, (bases.get(l.bp) ?? 0) + l.ht);
      for (const [bp, base] of bases) {
        const cur = onPayments.get(bp) ?? { base: 0, vat: 0 };
        cur.base += Math.round(base * ratio);
        cur.vat += Math.round(((base * bp) / 10000) * ratio);
        onPayments.set(bp, cur);
      }
    }
    const deductible = data.purchases.reduce((t, p) => t + p.totalTaxCents, 0);
    const sort = (m: Map<number, { base: number; vat: number }>) => [...m.entries()].sort((a, b) => b[0] - a[0]).map(([rateBp, v]) => ({ rateBp, baseCents: v.base, vatCents: v.vat }));

    return {
      today,
      settings: info.settings,
      vatOnDebits: info.vatOnDebits,
      vatRegime: info.vatRegime,
      entries: data.entries,
      sales: data.salesDocs.map((d) => {
        const row = data.docs.find((x) => x.id === d.id)!;
        return { ...d, restCents: Math.max(0, row.totalTtcCents - row.creditedCents - row.deductionCents - row.paidCents) };
      }),
      purchases: data.purchases.map((p) => ({ ...p, supplier: data.supplier.get(p.supplierId)! })),
      clientPayments: data.payments.map((p) => ({ ...p, client: data.client.get(p.clientId)! })),
      supplierPayments: data.paidPurchases.map((p) => ({ ...p, supplier: data.supplier.get(p.supplierId)! })),
      vat: { collected: sort(collected), onPayments: sort(onPayments), deductibleCents: deductible },
    };
  });
}

export type AccountingPeriod = Awaited<ReturnType<typeof accountingPeriod>>;

/** Fichier FEC de l'exercice qui contient `anyDate`. */
export async function exportFec(ctx: Ctx, anyDate: string): Promise<{ filename: string; content: string; period: Period; entries: number }> {
  assertCan(ctx, "compta.acces");
  return withTenant(ctx.orgId, async (tx) => {
    const info = await orgInfo(tx, ctx.orgId);
    const period = fiscalYear(info.settings.fiscalYearStartMonth, anyDate);
    const { entries } = await loadEntries(tx, ctx.orgId, period, info.settings, info.tz);
    return { filename: fecFileName(info.siret?.slice(0, 9) ?? null, period.to), content: toFec(entries, info.settings), period, entries: entries.length };
  });
}

export async function exportEntries(ctx: Ctx, period: Period) {
  assertCan(ctx, "compta.acces");
  return withTenant(ctx.orgId, async (tx) => {
    const info = await orgInfo(tx, ctx.orgId);
    const data = await loadEntries(tx, ctx.orgId, period, info.settings, info.tz);
    return { ...data, settings: info.settings };
  });
}

/** Pointage d'un règlement sur le relevé bancaire (ou annulation du pointage). */
export async function setBankChecked(ctx: Ctx, kind: "client" | "fournisseur", id: string, checked: boolean): Promise<void> {
  assertCan(ctx, "compta.acces");
  await withTenant(ctx.orgId, async (tx) => {
    const on = checked ? localDate((await orgInfo(tx, ctx.orgId)).tz) : null;
    const updated =
      kind === "client"
        ? await tx.update(documentPayments).set({ bankCheckedOn: on }).where(eq(documentPayments.id, id)).returning({ id: documentPayments.id })
        : await tx.update(purchaseInvoices).set({ bankCheckedOn: on }).where(and(eq(purchaseInvoices.id, id), isNotNull(purchaseInvoices.paidOn))).returning({ id: purchaseInvoices.id });
    if (!updated.length) throw new NotFoundError("Règlement introuvable");
  });
}

/** Taux de TVA de l'entreprise (pour le compte de TVA collectée par taux). */
export async function accountingTaxRates(ctx: Ctx): Promise<{ bp: number; label: string }[]> {
  assertCan(ctx, "compta.acces");
  return withTenant(ctx.orgId, async (tx) => {
    const rows = await tx.select({ bp: taxRates.rateBp, label: taxRates.label }).from(taxRates).where(eq(taxRates.active, true)).orderBy(asc(taxRates.position));
    const seen = new Set<number>();
    return rows.filter((r) => r.bp > 0 && !seen.has(r.bp) && seen.add(r.bp)).map((r) => ({ bp: r.bp, label: `TVA ${(r.bp / 100).toLocaleString("fr-FR")} % (${r.label})` }));
  });
}
