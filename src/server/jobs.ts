/**
 * Lot G — Chantiers et rentabilité.
 *
 * Un chantier = un devis validé (accepté, déjà facturé ou déjà commencé), ou une facture sans devis.
 * On rassemble ce qui a été vendu et facturé, et tout ce que le chantier a coûté : factures
 * d'achat rattachées, matériel sorti du stock, main-d'œuvre des interventions terminées et
 * coûts saisis à la main. Les calculs sont dans src/lib/jobs.ts.
 */
import "server-only";
import { and, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { withTenant, type Tx } from "@/db";
import {
  catalogItems,
  clients,
  companySettings,
  documents,
  interventionTechnicians,
  interventions,
  jobCosts,
  memberCosts,
  memberRates,
  organizations,
  purchaseInvoices,
  purchaseOrderLines,
  stockMovements,
  suppliers,
  type DocumentRow,
} from "@/db/schema";
import { addDays, localDate } from "@/lib/dates";
import { computeJob, hourlyFor, interventionMinutes, jobCostKindLabel, type JobRates, type JobResult } from "@/lib/jobs";
import { equipmentCostsFor } from "./assets";
import { recordRateChange } from "./hr";
import { assertCan } from "@/lib/permissions";
import type { CostRatesInput, JobCostInput } from "@/lib/validation";
import { NotFoundError, type Ctx } from "./clients";
import { allMemberNames, teamOptions } from "./members";
import { ensureDefaults } from "./settings";

export class JobError extends Error {}

type Group = { anchor: DocumentRow; invoices: DocumentRow[]; credits: DocumentRow[] };

/** Documents du chantier : le devis (ou la facture seule), ses acomptes et factures, leurs avoirs. */
async function groups(tx: Tx, anchors: DocumentRow[]): Promise<Group[]> {
  if (!anchors.length) return [];
  const ids = anchors.map((a) => a.id);
  const children = await tx
    .select()
    .from(documents)
    .where(and(inArray(documents.sourceId, ids), ne(documents.status, "brouillon"), isNull(documents.deletedAt), inArray(documents.type, ["acompte", "facture"])));
  const creditSources = [...ids, ...children.map((c) => c.id)];
  const credits = await tx
    .select()
    .from(documents)
    .where(and(inArray(documents.sourceId, creditSources), eq(documents.type, "avoir"), ne(documents.status, "brouillon"), isNull(documents.deletedAt)));
  return anchors.map((anchor) => {
    const inv = children.filter((c) => c.sourceId === anchor.id);
    const scope = new Set([anchor.id, ...inv.map((i) => i.id)]);
    return { anchor, invoices: inv, credits: credits.filter((c) => c.sourceId && scope.has(c.sourceId)) };
  });
}

export async function rates(tx: Tx, orgId: string): Promise<JobRates> {
  const [s] = await tx.select({ d: companySettings.labourHourCostCents }).from(companySettings).where(eq(companySettings.orgId, orgId));
  const rows = await tx.select().from(memberCosts).where(isNull(memberCosts.deletedAt));
  const hist = await tx.select({ userId: memberRates.userId, effectiveFrom: memberRates.effectiveFrom, hourlyCostCents: memberRates.hourlyCostCents }).from(memberRates).where(isNull(memberRates.deletedAt));
  const history = new Map<string, { effectiveFrom: string; hourlyCostCents: number }[]>();
  for (const h of hist) history.set(h.userId, [...(history.get(h.userId) ?? []), h]);
  return { defaultCents: s?.d ?? null, byUser: new Map(rows.map((r) => [r.userId, r.hourlyCostCents])), history };
}

/** Tout ce qui alimente le calcul, pour une liste de chantiers (quelques requêtes groupées). */
async function loadCosts(tx: Tx, gs: Group[]) {
  const scopeOf = new Map<string, string>(); // document → chantier
  for (const g of gs) {
    scopeOf.set(g.anchor.id, g.anchor.id);
    for (const i of g.invoices) scopeOf.set(i.id, g.anchor.id);
  }
  const docIds = [...scopeOf.keys()];
  if (!docIds.length) return { scopeOf, purchases: [], stock: [], labour: [], manual: [], equipment: [] };

  const purchases = await tx
    .select({
      id: purchaseInvoices.id,
      documentId: purchaseInvoices.documentId,
      memberId: purchaseInvoices.memberId,
      supplierName: suppliers.name,
      supplierNumber: purchaseInvoices.supplierNumber,
      invoiceDate: purchaseInvoices.invoiceDate,
      category: purchaseInvoices.category,
      totalHtCents: purchaseInvoices.totalHtCents,
      purchaseOrderId: purchaseInvoices.purchaseOrderId,
    })
    .from(purchaseInvoices)
    .innerJoin(suppliers, eq(suppliers.id, purchaseInvoices.supplierId))
    .where(and(inArray(purchaseInvoices.documentId, docIds), isNull(purchaseInvoices.deletedAt)));
  // Part de la commande entrée en stock (comptée à la sortie de stock, pas sur la facture)
  const orderIds = [...new Set(purchases.map((p) => p.purchaseOrderId).filter((x): x is string => !!x))];
  const stocked = orderIds.length
    ? await tx
        .select({
          orderId: purchaseOrderLines.orderId,
          cents: sql<number>`coalesce(sum(${purchaseOrderLines.receivedX1000}::bigint * ${purchaseOrderLines.unitCostCents} / 1000), 0)::int`,
        })
        .from(purchaseOrderLines)
        .innerJoin(catalogItems, eq(catalogItems.id, purchaseOrderLines.itemId))
        .where(and(inArray(purchaseOrderLines.orderId, orderIds), or(eq(catalogItems.trackStock, true), eq(catalogItems.trackSerial, true))))
        .groupBy(purchaseOrderLines.orderId)
    : [];
  const stockedBy = new Map(stocked.map((s) => [s.orderId, Number(s.cents)]));

  const stock = await tx
    .select({
      documentId: stockMovements.documentId,
      itemName: catalogItems.name,
      unit: catalogItems.unit,
      quantityX1000: stockMovements.quantityX1000,
      unitCostCents: stockMovements.unitCostCents,
      at: stockMovements.createdAt,
    })
    .from(stockMovements)
    .innerJoin(catalogItems, eq(catalogItems.id, stockMovements.itemId))
    .where(and(inArray(stockMovements.documentId, docIds), eq(stockMovements.kind, "sortie"), isNull(stockMovements.deletedAt)));

  const ints = await tx
    .select({ id: interventions.id, documentId: interventions.documentId, number: interventions.number, title: interventions.title, type: interventions.type, startedAt: interventions.startedAt, finishedAt: interventions.finishedAt })
    .from(interventions)
    .where(and(inArray(interventions.documentId, docIds), eq(interventions.status, "terminee"), isNull(interventions.deletedAt)));
  const techs = ints.length ? await tx.select().from(interventionTechnicians).where(inArray(interventionTechnicians.interventionId, ints.map((i) => i.id))) : [];

  const manual = await tx
    .select()
    .from(jobCosts)
    .where(and(inArray(jobCosts.documentId, gs.map((g) => g.anchor.id)), isNull(jobCosts.deletedAt)))
    .orderBy(desc(jobCosts.on), desc(jobCosts.createdAt));
  const equipment = await equipmentCostsFor(tx, docIds);

  return {
    scopeOf,
    equipment,
    purchases: purchases.map((p) => ({ ...p, stockedCents: p.purchaseOrderId ? Math.min(stockedBy.get(p.purchaseOrderId) ?? 0, p.totalHtCents) : 0 })),
    stock: stock.map((s) => ({ ...s, costCents: s.unitCostCents == null ? null : Math.round((-s.quantityX1000 * s.unitCostCents) / 1000) })),
    labour: ints.map((i) => ({ ...i, on: i.finishedAt ? i.finishedAt.toISOString().slice(0, 10) : null, minutes: interventionMinutes(i.startedAt, i.finishedAt), technicians: techs.filter((t) => t.interventionId === i.id).map((t) => ({ userId: t.userId })) })),
    manual,
  };
}

type Loaded = Awaited<ReturnType<typeof loadCosts>>;

function compute(g: Group, c: Loaded, r: Awaited<ReturnType<typeof rates>>): JobResult {
  const mine = (docId: string | null) => !!docId && c.scopeOf.get(docId) === g.anchor.id;
  const creditsHt = g.credits.reduce((s, d) => s + d.totalHtCents, 0);
  const creditsTtc = g.credits.reduce((s, d) => s + d.totalTtcCents, 0);
  const isQuote = g.anchor.type === "devis";
  const billed = isQuote ? g.invoices : [g.anchor, ...g.invoices];
  const invoicedHt = billed.reduce((s, d) => s + d.totalHtCents, 0) - creditsHt;
  return computeJob({
    soldHtCents: isQuote ? g.anchor.totalHtCents : invoicedHt,
    plannedCostCents: g.anchor.totalCostCents,
    invoicedHtCents: invoicedHt,
    invoicedTtcCents: billed.reduce((s, d) => s + d.totalTtcCents, 0) - creditsTtc,
    paidTtcCents: billed.reduce((s, d) => s + d.paidCents, 0),
    purchases: c.purchases.filter((p) => mine(p.documentId)),
    stockIssues: c.stock.filter((s) => mine(s.documentId)),
    labour: c.labour.filter((l) => mine(l.documentId)).map((l) => ({ interventionId: l.id, minutes: l.minutes, on: l.on, technicians: l.technicians })),
    manual: c.manual.filter((m) => m.documentId === g.anchor.id),
    equipment: c.equipment.filter((e) => mine(e.documentId)),
    rates: r,
  });
}

/** Devis validés acceptés ou déjà facturés, et factures faites sans devis. */
function anchorCondition(since: string) {
  return and(
    isNull(documents.deletedAt),
    ne(documents.status, "brouillon"),
    // Repris d'un ancien logiciel : seul un devis accepté pas encore facturé est un chantier à suivre.
    sql`(${documents.importedAt} is null or (${documents.type} = 'devis' and ${documents.status} = 'accepte' and not ${documents.importedInvoiced}))`,
    gte(documents.issueDate, since),
    or(
      and(
        eq(documents.type, "devis"),
        ne(documents.status, "refuse"),
        ne(documents.status, "annule"),
        or(
          eq(documents.status, "accepte"),
          sql`exists (select 1 from documents c where c.source_id = ${documents.id} and c.type in ('acompte','facture') and c.status <> 'brouillon' and c.deleted_at is null)`,
          // Devis pas encore signé mais déjà en cours : achats, sorties de stock, interventions ou coûts saisis
          sql`exists (select 1 from purchase_invoices p where p.document_id = ${documents.id} and p.deleted_at is null)`,
          sql`exists (select 1 from stock_movements m where m.document_id = ${documents.id} and m.kind = 'sortie' and m.deleted_at is null)`,
          sql`exists (select 1 from interventions i where i.document_id = ${documents.id} and i.deleted_at is null and i.status <> 'annulee')`,
          sql`exists (select 1 from job_costs j where j.document_id = ${documents.id} and j.deleted_at is null)`,
        ),
      ),
      and(
        eq(documents.type, "facture"),
        or(isNull(documents.sourceId), sql`not exists (select 1 from documents s where s.id = ${documents.sourceId} and s.type = 'devis')`),
      ),
    ),
  );
}

export type JobFilter = "en-cours" | "factures" | "tous";

export async function listJobs(ctx: Ctx, opts: { filter?: JobFilter; months?: number } = {}) {
  assertCan(ctx, "chantiers.rentabilite");
  return withTenant(ctx.orgId, async (tx) => {
    const [org] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    const since = addDays(localDate(org?.tz ?? "Europe/Paris"), -31 * (opts.months ?? 24));
    const anchors = await tx
      .select({ d: documents, clientName: clients.displayName })
      .from(documents)
      .innerJoin(clients, eq(clients.id, documents.clientId))
      .where(anchorCondition(since))
      .orderBy(desc(documents.issueDate), desc(documents.createdAt))
      .limit(400);
    const gs = await groups(tx, anchors.map((a) => a.d));
    const [c, r] = await Promise.all([loadCosts(tx, gs), rates(tx, ctx.orgId)]);
    const rows = gs.map((g, i) => ({
      id: g.anchor.id,
      type: g.anchor.type,
      number: g.anchor.number,
      subject: g.anchor.subject,
      issueDate: g.anchor.issueDate,
      clientId: g.anchor.clientId,
      clientName: anchors[i].clientName,
      result: compute(g, c, r),
    }));
    const f = opts.filter ?? "en-cours";
    return rows.filter((x) => f === "tous" || (f === "en-cours" ? x.result.toInvoiceHtCents > 0 : x.result.toInvoiceHtCents === 0));
  });
}

export async function getJob(ctx: Ctx, id: string) {
  assertCan(ctx, "chantiers.rentabilite");
  const data = await withTenant(ctx.orgId, async (tx) => {
    const [row] = await tx
      .select({ d: documents, clientName: clients.displayName })
      .from(documents)
      .innerJoin(clients, eq(clients.id, documents.clientId))
      .where(and(eq(documents.id, id), isNull(documents.deletedAt)));
    if (!row || row.d.status === "brouillon" || (row.d.type !== "devis" && row.d.type !== "facture")) throw new NotFoundError("Chantier introuvable");
    let anchor = row.d;
    // Une facture issue d'un devis : le chantier est le devis
    if (anchor.type === "facture" && anchor.sourceId) {
      const [src] = await tx.select().from(documents).where(eq(documents.id, anchor.sourceId));
      if (src?.type === "devis") anchor = src;
    }
    const [g] = await groups(tx, [anchor]);
    const [c, r] = await Promise.all([loadCosts(tx, [g]), rates(tx, ctx.orgId)]);
    return { g, c, r, clientName: row.clientName };
  });
  const names = await allMemberNames(ctx.orgId);
  const { g, c, r } = data;
  return {
    anchor: g.anchor,
    clientName: data.clientName,
    invoices: g.invoices,
    credits: g.credits,
    result: compute(g, c, r),
    purchases: c.purchases.map((p) => ({ ...p, memberName: p.memberId ? (names.get(p.memberId) ?? null) : null })),
    stock: c.stock,
    labour: c.labour.map((l) => ({
      ...l,
      technicians: l.technicians.map((t) => {
        const hourly = hourlyFor(r, t.userId, l.on);
        return { userId: t.userId, name: names.get(t.userId) ?? "?", hourlyCents: hourly, costCents: hourly == null ? null : Math.round((hourly * l.minutes) / 60) };
      }),
    })),
    manual: c.manual.map((m) => ({ ...m, userName: m.userId ? (names.get(m.userId) ?? null) : null })),
    equipment: c.equipment,
    hasDefaultRate: r.defaultCents != null,
  };
}

export type JobDetail = Awaited<ReturnType<typeof getJob>>;

async function assertAnchor(tx: Tx, documentId: string) {
  const [d] = await tx.select().from(documents).where(and(eq(documents.id, documentId), isNull(documents.deletedAt)));
  if (!d || d.status === "brouillon" || (d.type !== "devis" && d.type !== "facture")) throw new NotFoundError("Chantier introuvable");
  return d;
}

export async function addJobCost(ctx: Ctx, input: JobCostInput): Promise<void> {
  assertCan(ctx, "chantiers.rentabilite");
  const names = input.userId ? await allMemberNames(ctx.orgId) : new Map<string, string>();
  if (input.userId && !names.has(input.userId)) throw new JobError("Membre inconnu.");
  if (input.kind === "sous_traitance" && input.userId) {
    const st = (await teamOptions(ctx.orgId)).find((m) => m.id === input.userId);
    if (st?.kind !== "sous_traitant") throw new JobError("Choisissez un sous-traitant de l'équipe.");
  }
  await withTenant(ctx.orgId, async (tx) => {
    await assertAnchor(tx, input.documentId);
    let unit = input.unitCost;
    if (input.kind === "main_oeuvre" && unit == null) {
      const r = await rates(tx, ctx.orgId);
      unit = (input.userId ? hourlyFor(r, input.userId, input.on) : null) ?? r.defaultCents;
      if (unit == null) throw new JobError("Indiquez le coût horaire, ou réglez un coût horaire par défaut.");
    }
    const label =
      input.label ??
      (input.kind === "main_oeuvre"
        ? `Main-d'œuvre${input.userId ? ` (${names.get(input.userId)})` : ""}`
        : input.kind === "sous_traitance" && input.userId
          ? `Sous-traitance (${names.get(input.userId)})`
          : jobCostKindLabel(input.kind));
    await tx
      .insert(jobCosts)
      .values({
        id: input.id,
        orgId: ctx.orgId,
        documentId: input.documentId,
        kind: input.kind,
        label,
        on: input.on,
        quantityX1000: input.quantity,
        unitCostCents: unit!,
        totalCents: Math.round((input.quantity * unit!) / 1000),
        userId: input.userId,
        createdBy: ctx.userId,
      })
      .onConflictDoNothing({ target: jobCosts.id });
  });
}

export async function deleteJobCost(ctx: Ctx, id: string): Promise<{ documentId: string }> {
  assertCan(ctx, "chantiers.rentabilite");
  return withTenant(ctx.orgId, async (tx) => {
    const [row] = await tx.update(jobCosts).set({ deletedAt: new Date() }).where(and(eq(jobCosts.id, id), isNull(jobCosts.deletedAt))).returning({ documentId: jobCosts.documentId });
    if (!row) throw new NotFoundError("Coût introuvable");
    return row;
  });
}

export async function getCostRates(ctx: Ctx) {
  assertCan(ctx, "chantiers.rentabilite");
  const team = await teamOptions(ctx.orgId);
  const r = await withTenant(ctx.orgId, async (tx) => {
    const [org] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    await ensureDefaults(tx, ctx.orgId, org.tz);
    return rates(tx, ctx.orgId);
  });
  return { defaultCents: r.defaultCents, members: team.map((m) => ({ ...m, hourlyCents: r.byUser.get(m.id) ?? null })) };
}

export async function updateCostRates(ctx: Ctx, input: CostRatesInput): Promise<void> {
  assertCan(ctx, "chantiers.rentabilite");
  const team = new Set((await teamOptions(ctx.orgId)).map((m) => m.id));
  await withTenant(ctx.orgId, async (tx) => {
    const [org] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    await ensureDefaults(tx, ctx.orgId, org.tz);
    await tx.update(companySettings).set({ labourHourCostCents: input.labourHourCost }).where(eq(companySettings.orgId, ctx.orgId));
    const today = localDate(org.tz);
    for (const m of input.members) {
      if (!team.has(m.userId)) continue;
      await recordRateChange(tx, ctx.orgId, m.userId, m.cost, today, ctx.userId);
      if (m.cost == null) await tx.delete(memberCosts).where(eq(memberCosts.userId, m.userId));
      else
        await tx
          .insert(memberCosts)
          .values({ orgId: ctx.orgId, userId: m.userId, hourlyCostCents: m.cost })
          .onConflictDoUpdate({ target: [memberCosts.orgId, memberCosts.userId], set: { hourlyCostCents: m.cost, deletedAt: null } });
    }
  });
}

/** Résumé pour la fiche du devis ou de la facture. */
export async function jobSummary(ctx: Ctx, documentId: string): Promise<{ id: string; result: JobResult } | null> {
  try {
    const j = await getJob(ctx, documentId);
    return { id: j.anchor.id, result: j.result };
  } catch (err) {
    if (err instanceof NotFoundError) return null;
    throw err;
  }
}

export function isJobError(err: unknown): err is JobError {
  return err instanceof JobError;
}

/**
 * Chiffre d'affaires facturé (HT, avoirs déduits) des chantiers auxquels appartiennent ces
 * documents : sert à répartir ce qu'un membre ou un matériel a « rapporté ».
 */
export async function anchorRevenue(tx: Tx, docIds: string[]) {
  const ids = [...new Set(docIds)];
  if (!ids.length) return { anchorOf: new Map<string, string>(), invoicedHt: new Map<string, number>(), anchors: new Map<string, DocumentRow>(), scope: new Map<string, string[]>() };
  const docs = await tx.select().from(documents).where(and(inArray(documents.id, ids), isNull(documents.deletedAt)));
  const sourceIds = docs.filter((d) => d.type !== "devis" && d.sourceId).map((d) => d.sourceId!) as string[];
  const sources = sourceIds.length ? await tx.select().from(documents).where(and(inArray(documents.id, sourceIds), isNull(documents.deletedAt))) : [];
  const anchorOf = new Map<string, string>();
  const anchors = new Map<string, DocumentRow>();
  for (const d of docs) {
    const src = d.type !== "devis" && d.sourceId ? sources.find((s) => s.id === d.sourceId && s.type === "devis") : undefined;
    const a = src ?? d;
    anchorOf.set(d.id, a.id);
    anchors.set(a.id, a);
  }
  const gs = await groups(tx, [...anchors.values()].filter((a) => a.status !== "brouillon"));
  const invoicedHt = new Map<string, number>();
  const scope = new Map<string, string[]>();
  for (const g of gs) {
    const billed = g.anchor.type === "devis" ? g.invoices : [g.anchor, ...g.invoices];
    invoicedHt.set(g.anchor.id, billed.reduce((s, d) => s + d.totalHtCents, 0) - g.credits.reduce((s, d) => s + d.totalHtCents, 0));
    scope.set(g.anchor.id, [g.anchor.id, ...g.invoices.map((i) => i.id)]);
  }
  return { anchorOf, invoicedHt, anchors, scope };
}
