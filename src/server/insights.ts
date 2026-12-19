/**
 * Vue d'ensemble d'un membre ou d'un matériel : ce qu'il a coûté et ce qu'il a rapporté,
 * mois par mois sur 12 mois.
 *
 * Membre
 *  - Coût : salarié avec heures hebdomadaires → heures payées × coût horaire chargé du moment
 *    (au prorata des dates d'entrée et de sortie). Sinon (sous-traitant, pas de contrat saisi) →
 *    heures d'intervention × coût horaire. S'y ajoutent les dépenses qui lui sont affectées
 *    (facture du sous-traitant, formation, EPI…).
 *  - Rapporté : pour chaque chantier facturé auquel il a participé, la part du chiffre d'affaires
 *    HT au prorata de ses heures sur ce chantier.
 * Matériel
 *  - Coût : dépenses affectées (carburant, entretien, réparations…).
 *  - Rapporté : jours sur chantier × coût d'usage par jour (ce qu'il « facture » aux chantiers).
 */
import "server-only";
import { and, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import { withTenant } from "@/db";
import {
  assetBookings,
  assets,
  clients,
  documents,
  employeeProfiles,
  interventionTechnicians,
  interventions,
  jobCosts,
  organizations,
  purchaseInvoices,
  suppliers,
} from "@/db/schema";
import { localDate } from "@/lib/dates";
import { bookingDays, bookingDaysIn, lastMonths, monthBounds, monthlyMinutes } from "@/lib/hr";
import { hourlyFor, interventionMinutes } from "@/lib/jobs";
import { assertCan } from "@/lib/permissions";
import { NotFoundError, type Ctx } from "./clients";
import { anchorRevenue, rates } from "./jobs";

export type MonthPoint = { month: string; costCents: number; revenueCents: number };

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000) + 1;
}

export async function memberInsights(ctx: Ctx, userId: string, kind: "salarie" | "sous_traitant") {
  assertCan(ctx, "chantiers.rentabilite");
  return withTenant(ctx.orgId, async (tx) => {
    const [org] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    const today = localDate(org?.tz ?? "Europe/Paris");
    const months = lastMonths(today, 12);
    const from = monthBounds(months[0]).from;
    const r = await rates(tx, ctx.orgId);
    const [profile] = await tx.select().from(employeeProfiles).where(eq(employeeProfiles.userId, userId));

    // Ses interventions terminées sur la période
    const mine = await tx
      .select({ id: interventions.id, documentId: interventions.documentId, startedAt: interventions.startedAt, finishedAt: interventions.finishedAt })
      .from(interventions)
      .innerJoin(interventionTechnicians, and(eq(interventionTechnicians.interventionId, interventions.id), eq(interventionTechnicians.userId, userId)))
      .where(and(isNull(interventions.deletedAt), eq(interventions.status, "terminee"), gte(interventions.finishedAt, new Date(`${from}T00:00:00Z`))));
    const onDay = (d: Date | null) => (d ? localDate(org?.tz ?? "Europe/Paris", d) : today);

    // Part du chiffre d'affaires des chantiers, au prorata des heures de chacun
    const rev = await anchorRevenue(tx, mine.map((i) => i.documentId).filter((x): x is string => !!x));
    const scopeDocs = [...rev.scope.values()].flat();
    const all = scopeDocs.length
      ? await tx
          .select({ id: interventions.id, documentId: interventions.documentId, startedAt: interventions.startedAt, finishedAt: interventions.finishedAt })
          .from(interventions)
          .where(and(isNull(interventions.deletedAt), eq(interventions.status, "terminee"), inArray(interventions.documentId, scopeDocs)))
      : [];
    const techCount = all.length
      ? await tx.select({ interventionId: interventionTechnicians.interventionId }).from(interventionTechnicians).where(inArray(interventionTechnicians.interventionId, all.map((i) => i.id)))
      : [];
    const techsOf = (id: string) => Math.max(1, techCount.filter((t) => t.interventionId === id).length);
    const anchorMinutes = new Map<string, number>();
    for (const i of all) {
      const a = rev.anchorOf.get(i.documentId!) ?? [...rev.scope.entries()].find(([, ids]) => ids.includes(i.documentId!))?.[0];
      if (!a) continue;
      anchorMinutes.set(a, (anchorMinutes.get(a) ?? 0) + interventionMinutes(i.startedAt, i.finishedAt) * techsOf(i.id));
    }

    const points = new Map<string, MonthPoint & { siteMinutes: number; paidMinutes: number }>(months.map((m) => [m, { month: m, costCents: 0, revenueCents: 0, siteMinutes: 0, paidMinutes: 0 }]));
    const contributions = new Map<string, { anchorId: string; revenueCents: number; minutes: number }>();
    for (const i of mine) {
      const day = onDay(i.finishedAt);
      const p = points.get(day.slice(0, 7));
      if (!p) continue;
      const minutes = interventionMinutes(i.startedAt, i.finishedAt);
      p.siteMinutes += minutes;
      if (!i.documentId) continue;
      const anchor = rev.anchorOf.get(i.documentId);
      if (!anchor) continue;
      const total = anchorMinutes.get(anchor) ?? 0;
      const share = total > 0 ? Math.round(((rev.invoicedHt.get(anchor) ?? 0) * minutes) / total) : 0;
      p.revenueCents += share;
      const c = contributions.get(anchor) ?? { anchorId: anchor, revenueCents: 0, minutes: 0 };
      c.revenueCents += share;
      c.minutes += minutes;
      contributions.set(anchor, c);
    }

    // Coût : heures payées (contrat) ou heures d'intervention
    const contractBased = kind === "salarie" && !!profile?.weeklyMinutes;
    let missingRate = false;
    if (contractBased) {
      for (const m of months) {
        const { from: s, to: e } = monthBounds(m);
        const start = profile!.hiredOn && profile!.hiredOn > s ? profile!.hiredOn : s;
        const endCap = e > today ? today : e;
        const end = profile!.leftOn && profile!.leftOn < endCap ? profile!.leftOn : endCap;
        if (end < start) continue;
        const fraction = daysBetween(start, end) / daysBetween(s, e);
        const paid = Math.round(monthlyMinutes(profile!.weeklyMinutes!) * fraction);
        const hourly = hourlyFor(r, userId, end);
        if (hourly == null) missingRate = true;
        const p = points.get(m)!;
        p.paidMinutes = paid;
        p.costCents += Math.round(((hourly ?? 0) * paid) / 60);
      }
    } else {
      for (const i of mine) {
        const day = onDay(i.finishedAt);
        const p = points.get(day.slice(0, 7));
        if (!p) continue;
        const hourly = hourlyFor(r, userId, day);
        if (hourly == null) {
          missingRate = true;
          continue;
        }
        p.costCents += Math.round((hourly * interventionMinutes(i.startedAt, i.finishedAt)) / 60);
      }
      const manual = await tx
        .select({ on: jobCosts.on, totalCents: jobCosts.totalCents })
        .from(jobCosts)
        .where(and(isNull(jobCosts.deletedAt), eq(jobCosts.userId, userId), gte(jobCosts.on, from)));
      for (const j of manual) {
        const p = points.get(j.on.slice(0, 7));
        if (p) p.costCents += j.totalCents;
      }
    }

    // Dépenses affectées (facture du sous-traitant, formation, EPI…)
    const expenses = await tx
      .select({
        id: purchaseInvoices.id,
        invoiceDate: purchaseInvoices.invoiceDate,
        totalHtCents: purchaseInvoices.totalHtCents,
        expenseKind: purchaseInvoices.expenseKind,
        supplierName: suppliers.name,
        notes: purchaseInvoices.notes,
      })
      .from(purchaseInvoices)
      .innerJoin(suppliers, eq(suppliers.id, purchaseInvoices.supplierId))
      .where(and(isNull(purchaseInvoices.deletedAt), eq(purchaseInvoices.memberId, userId), gte(purchaseInvoices.invoiceDate, from)));
    for (const x of expenses) {
      const p = points.get(x.invoiceDate.slice(0, 7));
      if (p) p.costCents += x.totalHtCents;
    }

    // Devis signés dont il est l'auteur (commercial)
    const signed = await tx
      .select({ totalHtCents: documents.totalHtCents })
      .from(documents)
      .where(and(isNull(documents.deletedAt), eq(documents.type, "devis"), eq(documents.status, "accepte"), eq(documents.createdBy, userId), gte(documents.issueDate, from)));

    // Chantiers où il est intervenu en sous-traitance : coûts saisis et factures affectées
    const subCosts = await tx
      .select({ documentId: jobCosts.documentId, totalCents: jobCosts.totalCents, on: jobCosts.on })
      .from(jobCosts)
      .where(and(isNull(jobCosts.deletedAt), eq(jobCosts.userId, userId), eq(jobCosts.kind, "sous_traitance"), gte(jobCosts.on, from)));
    const subInvoices = await tx
      .select({ documentId: purchaseInvoices.documentId, totalCents: purchaseInvoices.totalHtCents })
      .from(purchaseInvoices)
      .where(and(isNull(purchaseInvoices.deletedAt), eq(purchaseInvoices.memberId, userId), gte(purchaseInvoices.invoiceDate, from)));
    const subBy = new Map<string, number>();
    for (const x of [...subCosts, ...subInvoices]) if (x.documentId) subBy.set(x.documentId, (subBy.get(x.documentId) ?? 0) + x.totalCents);
    const subDocs = subBy.size
      ? await tx
          .select({ id: documents.id, number: documents.number, type: documents.type, subject: documents.subject, sourceId: documents.sourceId, client: clients.displayName })
          .from(documents)
          .innerJoin(clients, eq(clients.id, documents.clientId))
          .where(inArray(documents.id, [...subBy.keys()]))
      : [];
    // Regroupé par chantier (devis d'origine), avec son prix de vente HT
    const anchorOf = (d: (typeof subDocs)[number]) => (d.type === "devis" || !d.sourceId ? d.id : d.sourceId);
    const subAnchorIds = [...new Set(subDocs.map(anchorOf))];
    const anchorsRows = subAnchorIds.length
      ? await tx
          .select({ id: documents.id, number: documents.number, subject: documents.subject, totalHtCents: documents.totalHtCents, client: clients.displayName })
          .from(documents)
          .innerJoin(clients, eq(clients.id, documents.clientId))
          .where(inArray(documents.id, subAnchorIds))
      : [];
    const subcontracted = anchorsRows
      .map((a) => ({
        documentId: a.id,
        number: a.number,
        client: a.client,
        subject: a.subject,
        soldHtCents: a.totalHtCents,
        costCents: subDocs.filter((d) => anchorOf(d) === a.id).reduce((sum, d) => sum + (subBy.get(d.id) ?? 0), 0),
      }))
      .sort((a, b) => b.costCents - a.costCents);

    const anchorIds = [...contributions.keys()];
    const names = anchorIds.length
      ? await tx.select({ id: documents.id, number: documents.number, type: documents.type, subject: documents.subject, client: clients.displayName }).from(documents).innerJoin(clients, eq(clients.id, documents.clientId)).where(inArray(documents.id, anchorIds))
      : [];
    const series = [...points.values()];
    const sum = (k: "costCents" | "revenueCents" | "siteMinutes" | "paidMinutes") => series.reduce((s, p) => s + p[k], 0);
    return {
      today,
      months: series,
      totals: { costCents: sum("costCents"), revenueCents: sum("revenueCents"), siteMinutes: sum("siteMinutes"), paidMinutes: sum("paidMinutes") },
      basis: contractBased ? ("contrat" as const) : ("heures" as const),
      missingRate,
      currentHourlyCents: hourlyFor(r, userId, today),
      salesCents: signed.reduce((s, d) => s + d.totalHtCents, 0),
      salesCount: signed.length,
      contributions: [...contributions.values()]
        .map((c) => ({ ...c, doc: names.find((n) => n.id === c.anchorId) ?? null }))
        .sort((a, b) => b.revenueCents - a.revenueCents)
        .slice(0, 8),
      expenses: expenses.sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate)),
      subcontracted,
    };
  });
}

export async function assetInsights(ctx: Ctx, assetId: string) {
  assertCan(ctx, "materiel.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [org] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    const today = localDate(org?.tz ?? "Europe/Paris");
    const [a] = await tx.select().from(assets).where(and(eq(assets.id, assetId), isNull(assets.deletedAt)));
    if (!a) throw new NotFoundError("Matériel introuvable");
    const months = lastMonths(today, 12);
    const from = monthBounds(months[0]).from;
    const expenses = await tx
      .select({ invoiceDate: purchaseInvoices.invoiceDate, totalHtCents: purchaseInvoices.totalHtCents, expenseKind: purchaseInvoices.expenseKind })
      .from(purchaseInvoices)
      .where(and(isNull(purchaseInvoices.deletedAt), eq(purchaseInvoices.assetId, assetId)));
    const bookings = await tx
      .select({ startOn: assetBookings.startOn, endOn: assetBookings.endOn, returnedOn: assetBookings.returnedOn })
      .from(assetBookings)
      .where(and(isNull(assetBookings.deletedAt), eq(assetBookings.assetId, assetId), lte(assetBookings.startOn, today)));
    const daily = a.dailyCostCents ?? 0;
    const series = months.map((m) => {
      const { from: s, to: e } = monthBounds(m);
      const end = e > today ? today : e;
      const days = bookings.reduce((sum, b) => sum + bookingDaysIn(b, s, end), 0);
      const costCents = expenses.filter((x) => x.invoiceDate.slice(0, 7) === m).reduce((sum, x) => sum + x.totalHtCents, 0);
      return { month: m, costCents, revenueCents: days * daily, days };
    });
    const byKind = new Map<string, number>();
    for (const x of expenses.filter((x) => x.invoiceDate >= from)) byKind.set(x.expenseKind ?? "autre", (byKind.get(x.expenseKind ?? "autre") ?? 0) + x.totalHtCents);
    const days12 = series.reduce((s, p) => s + p.days, 0);
    const cost12 = series.reduce((s, p) => s + p.costCents, 0);
    const lifetimeDays = bookings.reduce((s, b) => s + (bookingDays(b) - Math.max(0, bookingDaysIn(b, addOne(today), "9999-12-31"))), 0);
    return {
      today,
      months: series,
      totals: { costCents: cost12, revenueCents: series.reduce((s, p) => s + p.revenueCents, 0), days: days12 },
      byKind: [...byKind.entries()].map(([kind, cents]) => ({ kind, cents })).sort((x, y) => y.cents - x.cents),
      /** Ce qu'une journée d'usage a réellement coûté sur 12 mois (aide à régler le coût par jour). */
      realDailyCents: days12 > 0 ? Math.round(cost12 / days12) : null,
      lifetime: {
        expensesCents: expenses.reduce((s, x) => s + x.totalHtCents, 0),
        purchaseCents: a.purchaseCents ?? 0,
        days: lifetimeDays,
      },
    };
  });
}

function addOne(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
