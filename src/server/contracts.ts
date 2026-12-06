/**
 * Lot H — Contrats d'entretien.
 *
 * Un contrat fixe la fréquence des visites et, s'il est payant, la facturation périodique.
 * La visite se planifie comme une intervention (rattachée au contrat) ; une fois terminée, la
 * prochaine visite est recalculée. La facture de la période est préparée en brouillon : elle
 * n'est émise qu'après relecture et validation par l'utilisateur.
 */
import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { withTenant, type Tx } from "@/db";
import {
  clients,
  contractEquipments,
  documents,
  equipments,
  interventions,
  maintenanceContracts,
  organizations,
  sites,
  taxRates,
  type MaintenanceContract,
} from "@/db/schema";
import { addDays, formatIsoDate, localDate } from "@/lib/dates";
import { addMonths } from "@/lib/fluids";
import { assertCan } from "@/lib/permissions";
import { documentDraftInput, type ContractInput } from "@/lib/validation";
import { NotFoundError, type Ctx } from "./clients";
import { saveDraft } from "./documents";

export class ContractError extends Error {}

/** Fin de la période en cours : un contrat à tacite reconduction repart pour un an à chaque échéance. */
export function effectiveEnd(c: Pick<MaintenanceContract, "endOn" | "tacitRenewal">, today: string): string | null {
  if (!c.endOn) return null;
  let end = c.endOn;
  if (c.tacitRenewal) while (end < today) end = addMonths(end, 12);
  return end;
}

async function orgToday(tx: Tx, orgId: string) {
  const [o] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, orgId));
  return localDate(o?.tz ?? "Europe/Paris");
}

export type ContractFilter = "actifs" | "visites" | "a-facturer" | "termines";

export async function listContracts(ctx: Ctx, opts: { filter?: ContractFilter; clientId?: string } = {}) {
  assertCan(ctx, "contrats.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const today = await orgToday(tx, ctx.orgId);
    const rows = await tx
      .select({
        c: maintenanceContracts,
        clientName: clients.displayName,
        siteCity: sites.city,
        equipmentCount: sql<number>`(select count(*)::int from ${contractEquipments} ce where ce.contract_id = ${maintenanceContracts.id})`,
        plannedVisit: sql<string | null>`(select i.id from ${interventions} i where i.contract_id = ${maintenanceContracts.id} and i.status in ('planifiee','en_cours') and i.deleted_at is null limit 1)`,
      })
      .from(maintenanceContracts)
      .innerJoin(clients, eq(clients.id, maintenanceContracts.clientId))
      .leftJoin(sites, eq(sites.id, maintenanceContracts.siteId))
      .where(and(isNull(maintenanceContracts.deletedAt), opts.clientId ? eq(maintenanceContracts.clientId, opts.clientId) : undefined))
      .orderBy(asc(maintenanceContracts.nextVisitOn), asc(clients.displayName));
    const soon = addDays(today, 30);
    const list = rows.map((r) => {
      const active = r.c.status === "actif";
      return {
        ...r.c,
        clientName: r.clientName,
        siteCity: r.siteCity,
        equipmentCount: r.equipmentCount,
        plannedVisitId: r.plannedVisit,
        endOnEffective: effectiveEnd(r.c, today),
        visitDue: active && !r.plannedVisit && !!r.c.nextVisitOn && r.c.nextVisitOn <= soon,
        invoiceDue: active && r.c.billing === "periodique" && !!r.c.nextInvoiceOn && r.c.nextInvoiceOn <= today,
      };
    });
    const f = opts.filter ?? (opts.clientId ? undefined : "actifs");
    const filtered = !f
      ? list
      : list.filter((c) =>
          f === "termines" ? c.status === "termine" : c.status === "actif" && (f === "actifs" || (f === "visites" ? c.visitDue : c.invoiceDue)),
        );
    return { today, rows: filtered, counts: { visites: list.filter((c) => c.visitDue).length, factures: list.filter((c) => c.invoiceDue).length } };
  });
}

export async function getContract(ctx: Ctx, id: string) {
  assertCan(ctx, "contrats.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const today = await orgToday(tx, ctx.orgId);
    const [row] = await tx
      .select({ c: maintenanceContracts, client: clients, site: sites })
      .from(maintenanceContracts)
      .innerJoin(clients, eq(clients.id, maintenanceContracts.clientId))
      .leftJoin(sites, eq(sites.id, maintenanceContracts.siteId))
      .where(and(eq(maintenanceContracts.id, id), isNull(maintenanceContracts.deletedAt)));
    if (!row) throw new NotFoundError("Contrat introuvable");
    const eqs = await tx
      .select({ id: equipments.id, kind: equipments.kind, brand: equipments.brand, model: equipments.model, serial: equipments.serial, location: equipments.location, status: equipments.status })
      .from(contractEquipments)
      .innerJoin(equipments, eq(equipments.id, contractEquipments.equipmentId))
      .where(eq(contractEquipments.contractId, id));
    const visits = await tx
      .select({ id: interventions.id, number: interventions.number, status: interventions.status, scheduledStart: interventions.scheduledStart, finishedAt: interventions.finishedAt, title: interventions.title })
      .from(interventions)
      .where(and(eq(interventions.contractId, id), isNull(interventions.deletedAt)))
      .orderBy(desc(sql`coalesce(${interventions.finishedAt}, ${interventions.scheduledStart}, ${interventions.createdAt})`));
    const invoices = await tx
      .select({
        id: documents.id,
        type: documents.type,
        number: documents.number,
        status: documents.status,
        issueDate: documents.issueDate,
        dueDate: documents.dueDate,
        validUntil: documents.validUntil,
        totalTtcCents: documents.totalTtcCents,
        paidCents: documents.paidCents,
        creditedCents: documents.creditedCents,
        deductionCents: documents.deductionCents,
        primeCents: documents.primeCents,
        primePaidCents: documents.primePaidCents,
        subject: documents.subject,
      })
      .from(documents)
      .where(and(eq(documents.contractId, id), isNull(documents.deletedAt)))
      .orderBy(desc(documents.createdAt));
    const [rate] = row.c.taxRateId ? await tx.select().from(taxRates).where(eq(taxRates.id, row.c.taxRateId)) : [null];
    return {
      contract: row.c,
      client: row.client,
      site: row.site,
      equipments: eqs,
      visits,
      invoices,
      taxRate: rate ?? null,
      today,
      endOnEffective: effectiveEnd(row.c, today),
      plannedVisit: visits.find((v) => v.status === "planifiee" || v.status === "en_cours") ?? null,
    };
  });
}

export async function saveContract(ctx: Ctx, input: ContractInput & { id: string }): Promise<{ id: string }> {
  assertCan(ctx, "contrats.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [c] = await tx.select({ id: clients.id }).from(clients).where(and(eq(clients.id, input.clientId), isNull(clients.deletedAt)));
    if (!c) throw new NotFoundError("Client introuvable");
    if (input.siteId) {
      const [s] = await tx.select({ clientId: sites.clientId }).from(sites).where(eq(sites.id, input.siteId));
      if (!s || s.clientId !== input.clientId) throw new ContractError("Ce lieu n'appartient pas au client.");
    }
    if (input.equipmentIds.length) {
      const eqs = await tx.select({ id: equipments.id, clientId: equipments.clientId }).from(equipments).where(inArray(equipments.id, input.equipmentIds));
      if (eqs.length !== new Set(input.equipmentIds).size || eqs.some((e) => e.clientId !== input.clientId)) throw new ContractError("Un des équipements n'appartient pas au client.");
    }
    if (input.taxRateId) {
      const [r] = await tx.select({ id: taxRates.id }).from(taxRates).where(eq(taxRates.id, input.taxRateId));
      if (!r) throw new NotFoundError("Taux de TVA introuvable");
    }
    const values = {
      clientId: input.clientId,
      siteId: input.siteId,
      title: input.title,
      startOn: input.startOn,
      endOn: input.endOn,
      tacitRenewal: input.tacitRenewal,
      visitEveryMonths: input.visitEveryMonths,
      nextVisitOn: input.nextVisitOn ?? input.startOn,
      billing: input.billing,
      priceCents: input.billing === "aucune" ? 0 : input.priceCents,
      billEveryMonths: input.billEveryMonths,
      taxRateId: input.taxRateId,
      nextInvoiceOn: input.billing === "periodique" ? (input.nextInvoiceOn ?? input.startOn) : null,
      notes: input.notes,
    };
    const [existing] = await tx.select().from(maintenanceContracts).where(eq(maintenanceContracts.id, input.id)).for("update");
    if (existing) {
      if (existing.deletedAt) throw new NotFoundError("Contrat introuvable");
      if (existing.clientId !== input.clientId) throw new ContractError("Le client d'un contrat ne peut pas changer.");
      await tx.update(maintenanceContracts).set(values).where(eq(maintenanceContracts.id, input.id));
      await tx.delete(contractEquipments).where(eq(contractEquipments.contractId, input.id));
    } else {
      await tx.insert(maintenanceContracts).values({ id: input.id, orgId: ctx.orgId, ...values, createdBy: ctx.userId });
    }
    if (input.equipmentIds.length) {
      await tx.insert(contractEquipments).values([...new Set(input.equipmentIds)].map((equipmentId) => ({ contractId: input.id, equipmentId, orgId: ctx.orgId })));
    }
    return { id: input.id };
  });
}

export async function terminateContract(ctx: Ctx, id: string): Promise<void> {
  assertCan(ctx, "contrats.gerer");
  await withTenant(ctx.orgId, async (tx) => {
    const today = await orgToday(tx, ctx.orgId);
    const res = await tx
      .update(maintenanceContracts)
      .set({ status: "termine", terminatedOn: today })
      .where(and(eq(maintenanceContracts.id, id), isNull(maintenanceContracts.deletedAt)))
      .returning({ id: maintenanceContracts.id });
    if (!res.length) throw new NotFoundError("Contrat introuvable");
  });
}

/**
 * Prépare la facture de la période en brouillon (à relire puis valider). Un brouillon déjà
 * préparé et pas encore validé est renvoyé plutôt que d'en créer un second.
 */
export async function prepareContractInvoice(ctx: Ctx, id: string): Promise<{ documentId: string; created: boolean }> {
  assertCan(ctx, "contrats.gerer");
  assertCan(ctx, "factures.emettre");
  const prep = await withTenant(ctx.orgId, async (tx) => {
    const [c] = await tx.select().from(maintenanceContracts).where(and(eq(maintenanceContracts.id, id), isNull(maintenanceContracts.deletedAt))).for("update");
    if (!c) throw new NotFoundError("Contrat introuvable");
    if (c.status !== "actif") throw new ContractError("Ce contrat est terminé.");
    if (c.billing !== "periodique" || !c.nextInvoiceOn) throw new ContractError("Ce contrat n'est pas facturé.");
    const [draft] = await tx
      .select({ id: documents.id })
      .from(documents)
      .where(and(eq(documents.contractId, id), eq(documents.status, "brouillon"), isNull(documents.deletedAt)));
    if (draft) return { existing: draft.id, c };
    let rateId = c.taxRateId;
    if (!rateId) {
      const [def] = await tx.select({ id: taxRates.id }).from(taxRates).where(and(eq(taxRates.isDefault, true), eq(taxRates.active, true)));
      rateId = def?.id ?? null;
    }
    return { existing: null, c, rateId };
  });
  if (prep.existing) return { documentId: prep.existing, created: false };
  const c = prep.c;
  const from = c.nextInvoiceOn!;
  const next = addMonths(from, c.billEveryMonths);
  const to = addDays(next, -1);
  const docId = crypto.randomUUID();
  await saveDraft(
    ctx,
    documentDraftInput.parse({
      id: docId,
      type: "facture",
      clientId: c.clientId,
      siteId: c.siteId,
      subject: `Contrat d'entretien : ${c.title}`,
      serviceDate: from,
      lines: [
        {
          kind: "article",
          itemKind: "prestation",
          designation: `Contrat d'entretien « ${c.title} »`,
          description: `Période du ${formatIsoDate(from)} au ${formatIsoDate(to)}`,
          quantityX1000: 1000,
          unit: "forfait",
          unitPriceCents: c.priceCents,
          discountBp: 0,
          taxRateId: prep.rateId ?? null,
        },
      ],
    }),
  );
  await withTenant(ctx.orgId, async (tx) => {
    await tx.update(documents).set({ contractId: c.id }).where(eq(documents.id, docId));
    await tx.update(maintenanceContracts).set({ nextInvoiceOn: next, lastInvoiceId: docId }).where(eq(maintenanceContracts.id, c.id));
  });
  return { documentId: docId, created: true };
}

/** Équipements couverts par un contrat actif (exclus des opportunités « entretien »). */
export async function equipmentsUnderContract(tx: Tx): Promise<Set<string>> {
  const rows = await tx
    .select({ id: contractEquipments.equipmentId })
    .from(contractEquipments)
    .innerJoin(maintenanceContracts, eq(maintenanceContracts.id, contractEquipments.contractId))
    .where(and(eq(maintenanceContracts.status, "actif"), isNull(maintenanceContracts.deletedAt)));
  return new Set(rows.map((r) => r.id));
}

export function isContractError(err: unknown): err is ContractError {
  return err instanceof ContractError;
}
