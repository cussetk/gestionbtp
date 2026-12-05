/**
 * Lot F — Registre des fluides frigorigènes : bouteilles, mouvements et bilan annuel.
 *
 * Le contenu d'une bouteille est la somme de ses mouvements (achat, charges, récupérations,
 * pesées, retour) : rien n'est écrasé. Le bilan annuel reprend les rubriques de la déclaration
 * à l'organisme agréé (stocks au 1er janvier et au 31 décembre, achats, charges, récupérations,
 * retours distributeur, cessions), à déposer avant le 31 janvier.
 */
import "server-only";
import { and, asc, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { withTenant, type Tx } from "@/db";
import { companySettings, equipments, fluidCylinders, fluidMovements, interventions, organizations, suppliers } from "@/db/schema";
import { cylinderEffect } from "@/lib/fluids";
import { assertCan } from "@/lib/permissions";
import type { CylinderInput, FluidSettingsInput } from "@/lib/validation";
import { NotFoundError, type Ctx } from "./clients";
import { ensureDefaults } from "./settings";

export class FluidError extends Error {}

/** Contenu (g) de chaque bouteille, d'après ses mouvements jusqu'à une date incluse. */
async function cylinderContents(tx: Tx, upTo?: string): Promise<Map<string, number>> {
  const rows = await tx
    .select({ cylinderId: fluidMovements.cylinderId, kind: fluidMovements.kind, grams: fluidMovements.grams })
    .from(fluidMovements)
    .where(and(isNull(fluidMovements.deletedAt), sql`${fluidMovements.cylinderId} is not null`, upTo ? lte(fluidMovements.on, upTo) : undefined));
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.cylinderId!, (out.get(r.cylinderId!) ?? 0) + cylinderEffect(r.kind, r.grams));
  return out;
}

export async function listCylinders(ctx: Ctx, opts: { all?: boolean } = {}) {
  assertCan(ctx, "fluides.registre");
  return withTenant(ctx.orgId, async (tx) => {
    const rows = await tx
      .select({ c: fluidCylinders, supplierName: suppliers.name })
      .from(fluidCylinders)
      .leftJoin(suppliers, eq(suppliers.id, fluidCylinders.supplierId))
      .where(and(isNull(fluidCylinders.deletedAt), opts.all ? undefined : eq(fluidCylinders.status, "en_service")))
      .orderBy(asc(fluidCylinders.status), asc(fluidCylinders.refrigerant), asc(fluidCylinders.identifier));
    const contents = await cylinderContents(tx);
    return rows.map((r) => ({ ...r.c, supplierName: r.supplierName, contentGrams: contents.get(r.c.id) ?? 0 }));
  });
}

export async function getCylinder(ctx: Ctx, id: string) {
  assertCan(ctx, "fluides.registre");
  return withTenant(ctx.orgId, async (tx) => {
    const [c] = await tx.select().from(fluidCylinders).where(and(eq(fluidCylinders.id, id), isNull(fluidCylinders.deletedAt)));
    if (!c) throw new NotFoundError("Bouteille introuvable");
    const moves = await registerRows(tx, { cylinderId: id });
    const content = (await cylinderContents(tx)).get(id) ?? 0;
    return { cylinder: c, moves, contentGrams: content };
  });
}

/** Nouvelle bouteille : une bouteille neuve entre au registre comme achat (fluide vierge). */
export async function saveCylinder(ctx: Ctx, input: CylinderInput & { id: string }): Promise<{ id: string }> {
  assertCan(ctx, "fluides.registre");
  return withTenant(ctx.orgId, async (tx) => {
    const [dup] = await tx
      .select({ id: fluidCylinders.id })
      .from(fluidCylinders)
      .where(and(eq(fluidCylinders.identifier, input.identifier), sql`${fluidCylinders.id} <> ${input.id}`));
    if (dup) throw new FluidError(`Une bouteille porte déjà le n° ${input.identifier}.`);
    if (input.supplierId) {
      const [s] = await tx.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, input.supplierId));
      if (!s) throw new NotFoundError("Fournisseur introuvable");
    }
    const [existing] = await tx.select().from(fluidCylinders).where(eq(fluidCylinders.id, input.id)).for("update");
    if (existing) {
      await tx
        .update(fluidCylinders)
        .set({ identifier: input.identifier, supplierId: input.supplierId, capacityGrams: input.capacity, notes: input.notes })
        .where(eq(fluidCylinders.id, input.id));
      return { id: input.id };
    }
    if (input.capacity != null && input.content != null && input.content > input.capacity) throw new FluidError("Le contenu dépasse la contenance de la bouteille.");
    await tx.insert(fluidCylinders).values({
      id: input.id,
      orgId: ctx.orgId,
      identifier: input.identifier,
      refrigerant: input.refrigerant,
      kind: input.kind,
      supplierId: input.supplierId,
      capacityGrams: input.capacity,
      receivedOn: input.receivedOn,
      notes: input.notes,
      createdBy: ctx.userId,
    });
    if (input.content && input.content > 0) {
      await tx.insert(fluidMovements).values({
        orgId: ctx.orgId,
        on: input.receivedOn,
        kind: input.kind === "neuve" ? "achat" : "pesee",
        quality: input.kind === "neuve" ? "vierge" : "dechet",
        refrigerant: input.refrigerant,
        grams: input.content,
        cylinderId: input.id,
        reference: input.reference,
        note: input.kind === "neuve" ? "Réception de la bouteille" : "Contenu initial de la bouteille de récupération",
        createdBy: ctx.userId,
      });
    }
    return { id: input.id };
  });
}

/** Pesée : corrige le contenu théorique (écart enregistré au registre). */
export async function weighCylinder(ctx: Ctx, input: { id: string; content: number | null; on: string; note: string | null }): Promise<{ deltaGrams: number }> {
  assertCan(ctx, "fluides.registre");
  return withTenant(ctx.orgId, async (tx) => {
    const [c] = await tx.select().from(fluidCylinders).where(and(eq(fluidCylinders.id, input.id), isNull(fluidCylinders.deletedAt))).for("update");
    if (!c) throw new NotFoundError("Bouteille introuvable");
    if (c.status !== "en_service") throw new FluidError("Cette bouteille n'est plus en service.");
    const current = (await cylinderContents(tx)).get(c.id) ?? 0;
    const delta = (input.content ?? 0) - current;
    if (delta !== 0) {
      await tx.insert(fluidMovements).values({
        orgId: ctx.orgId,
        on: input.on,
        kind: "pesee",
        quality: c.kind === "neuve" ? "vierge" : "dechet",
        refrigerant: c.refrigerant,
        grams: delta,
        cylinderId: c.id,
        note: input.note ?? "Pesée",
        createdBy: ctx.userId,
      });
    }
    return { deltaGrams: delta };
  });
}

/** Bouteille vide, ou rendue au distributeur (le reste éventuel sort du registre). */
export async function closeCylinder(ctx: Ctx, input: { id: string; returnedOn: string; returnReference: string | null; status: "vide" | "rendue" }): Promise<void> {
  assertCan(ctx, "fluides.registre");
  await withTenant(ctx.orgId, async (tx) => {
    const [c] = await tx.select().from(fluidCylinders).where(and(eq(fluidCylinders.id, input.id), isNull(fluidCylinders.deletedAt))).for("update");
    if (!c) throw new NotFoundError("Bouteille introuvable");
    if (c.status === "rendue") throw new FluidError("Bouteille déjà rendue.");
    const left = (await cylinderContents(tx)).get(c.id) ?? 0;
    if (input.status === "vide" && left > 0) {
      throw new FluidError(`Il reste ${(left / 1000).toLocaleString("fr-FR")} kg d'après le registre : faites une pesée, ou déclarez-la rendue au distributeur.`);
    }
    if (input.status === "rendue" && left > 0) {
      await tx.insert(fluidMovements).values({
        orgId: ctx.orgId,
        on: input.returnedOn,
        kind: "retour",
        quality: c.kind === "neuve" ? "vierge" : "dechet",
        refrigerant: c.refrigerant,
        grams: left,
        cylinderId: c.id,
        reference: input.returnReference,
        note: c.kind === "recuperation" ? "Remise au distributeur pour traitement" : "Retour au distributeur",
        createdBy: ctx.userId,
      });
    }
    await tx
      .update(fluidCylinders)
      .set({ status: input.status, returnedOn: input.returnedOn, returnReference: input.returnReference })
      .where(eq(fluidCylinders.id, c.id));
  });
}

async function registerRows(tx: Tx, opts: { from?: string; to?: string; refrigerant?: string; cylinderId?: string; limit?: number }) {
  return tx
    .select({
      id: fluidMovements.id,
      on: fluidMovements.on,
      kind: fluidMovements.kind,
      quality: fluidMovements.quality,
      refrigerant: fluidMovements.refrigerant,
      grams: fluidMovements.grams,
      reference: fluidMovements.reference,
      note: fluidMovements.note,
      cylinderId: fluidMovements.cylinderId,
      cylinder: fluidCylinders.identifier,
      interventionId: fluidMovements.interventionId,
      interventionNumber: interventions.number,
      equipmentId: fluidMovements.equipmentId,
      equipmentBrand: equipments.brand,
      equipmentModel: equipments.model,
    })
    .from(fluidMovements)
    .leftJoin(fluidCylinders, eq(fluidCylinders.id, fluidMovements.cylinderId))
    .leftJoin(interventions, eq(interventions.id, fluidMovements.interventionId))
    .leftJoin(equipments, eq(equipments.id, fluidMovements.equipmentId))
    .where(
      and(
        isNull(fluidMovements.deletedAt),
        opts.from ? gte(fluidMovements.on, opts.from) : undefined,
        opts.to ? lte(fluidMovements.on, opts.to) : undefined,
        opts.refrigerant ? eq(fluidMovements.refrigerant, opts.refrigerant) : undefined,
        opts.cylinderId ? eq(fluidMovements.cylinderId, opts.cylinderId) : undefined,
      ),
    )
    .orderBy(desc(fluidMovements.on), desc(fluidMovements.createdAt))
    .limit(opts.limit ?? 1000);
}

export async function fluidRegister(ctx: Ctx, opts: { year: number; refrigerant?: string }) {
  assertCan(ctx, "fluides.registre");
  return withTenant(ctx.orgId, (tx) => registerRows(tx, { from: `${opts.year}-01-01`, to: `${opts.year}-12-31`, refrigerant: opts.refrigerant }));
}

export type AnnualLine = {
  refrigerant: string;
  stockStart: { vierge: number; dechet: number };
  purchased: number;
  charged: { vierge: number; recycle: number; regenere: number };
  recovered: { traitement: number; reutilisation: number };
  returned: { vierge: number; dechet: number };
  ceded: number;
  adjustments: number;
  stockEnd: { vierge: number; dechet: number };
};

/** Bilan annuel par fluide (grammes), pour la déclaration à l'organisme agréé. */
export async function annualReport(ctx: Ctx, year: number): Promise<AnnualLine[]> {
  assertCan(ctx, "fluides.registre");
  return withTenant(ctx.orgId, async (tx) => {
    const start = `${year}-01-01`;
    const end = `${year}-12-31`;
    const cylinders = await tx.select({ id: fluidCylinders.id, kind: fluidCylinders.kind, refrigerant: fluidCylinders.refrigerant }).from(fluidCylinders);
    const kindOf = new Map(cylinders.map((c) => [c.id, c]));
    const before = await cylinderContents(tx, `${year - 1}-12-31`);
    const after = await cylinderContents(tx, end);
    const moves = await registerRows(tx, { from: start, to: end, limit: 100_000 });
    const lines = new Map<string, AnnualLine>();
    const line = (r: string) => {
      let l = lines.get(r);
      if (!l) {
        l = {
          refrigerant: r,
          stockStart: { vierge: 0, dechet: 0 },
          purchased: 0,
          charged: { vierge: 0, recycle: 0, regenere: 0 },
          recovered: { traitement: 0, reutilisation: 0 },
          returned: { vierge: 0, dechet: 0 },
          ceded: 0,
          adjustments: 0,
          stockEnd: { vierge: 0, dechet: 0 },
        };
        lines.set(r, l);
      }
      return l;
    };
    for (const [id, g] of before) {
      const c = kindOf.get(id);
      if (c && g) line(c.refrigerant).stockStart[c.kind === "neuve" ? "vierge" : "dechet"] += g;
    }
    for (const [id, g] of after) {
      const c = kindOf.get(id);
      if (c && g) line(c.refrigerant).stockEnd[c.kind === "neuve" ? "vierge" : "dechet"] += g;
    }
    for (const m of moves) {
      const l = line(m.refrigerant);
      switch (m.kind) {
        case "achat":
          l.purchased += m.grams;
          break;
        case "charge":
          if (m.quality === "recycle") l.charged.recycle += m.grams;
          else if (m.quality === "regenere") l.charged.regenere += m.grams;
          else l.charged.vierge += m.grams;
          break;
        case "recuperation":
          if (m.quality === "recycle") l.recovered.reutilisation += m.grams;
          else l.recovered.traitement += m.grams;
          break;
        case "retour":
          l.returned[m.quality === "dechet" ? "dechet" : "vierge"] += m.grams;
          break;
        case "cession":
          l.ceded += m.grams;
          break;
        case "pesee":
          l.adjustments += m.grams;
          break;
      }
    }
    return [...lines.values()].sort((a, b) => a.refrigerant.localeCompare(b.refrigerant));
  });
}

// ─── Réglages : attestation de capacité et détecteur ──────────────────────

export async function getFluidSettings(ctx: Ctx) {
  assertCan(ctx, "fluides.registre");
  return withTenant(ctx.orgId, async (tx) => {
    const [org] = await tx.select({ certificate: organizations.fluidCapacityCertificate, timezone: organizations.timezone, siret: organizations.siret }).from(organizations).where(eq(organizations.id, ctx.orgId));
    await ensureDefaults(tx, ctx.orgId, org.timezone);
    const [s] = await tx
      .select({
        body: companySettings.fluidCertificateBody,
        expiry: companySettings.fluidCertificateExpiry,
        detectorId: companySettings.leakDetectorId,
        detectorCheckedOn: companySettings.leakDetectorCheckedOn,
      })
      .from(companySettings)
      .where(eq(companySettings.orgId, ctx.orgId));
    return { certificate: org.certificate, siret: org.siret, ...s };
  });
}

export async function updateFluidSettings(ctx: Ctx, input: FluidSettingsInput): Promise<void> {
  assertCan(ctx, "fluides.registre");
  await withTenant(ctx.orgId, async (tx) => {
    const [org] = await tx.select({ timezone: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    await ensureDefaults(tx, ctx.orgId, org.timezone);
    await tx.update(organizations).set({ fluidCapacityCertificate: input.fluidCapacityCertificate }).where(eq(organizations.id, ctx.orgId));
    await tx
      .update(companySettings)
      .set({
        fluidCertificateBody: input.fluidCertificateBody,
        fluidCertificateExpiry: input.fluidCertificateExpiry,
        leakDetectorId: input.leakDetectorId,
        leakDetectorCheckedOn: input.leakDetectorCheckedOn,
      })
      .where(eq(companySettings.orgId, ctx.orgId));
  });
}

export function isFluidError(err: unknown): err is FluidError {
  return err instanceof FluidError;
}
