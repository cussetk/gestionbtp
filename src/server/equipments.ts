/**
 * Lot F — Parc d'équipements.
 *
 * Chaque appareil posé chez un client a sa fiche : fluide, charge, équivalent CO2, périodicité
 * des contrôles d'étanchéité (calculée, jamais saisie), historique des interventions et QR code.
 * Le QR code renvoie vers une page publique sans donnée personnelle du client.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, ilike, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { getDb, withTenant, type Tx } from "@/db";
import {
  catalogItems,
  clients,
  equipments,
  fluidRecords,
  interventionEquipments,
  interventions,
  organizations,
  serialNumbers,
  sites,
  type Equipment,
} from "@/db/schema";
import { addMonths, leakRule, nextLeakCheck } from "@/lib/fluids";
import { localDate } from "@/lib/dates";
import { assertCan, can } from "@/lib/permissions";
import { escapeLike } from "@/lib/text";
import type { EquipmentInput } from "@/lib/validation";
import { NotFoundError, type Ctx } from "./clients";

export class EquipmentError extends Error {}

/** Jeton du QR code : 12 caractères, non devinable. */
export function newQrToken(): string {
  return randomBytes(9).toString("base64url");
}

/**
 * Prochain contrôle d'étanchéité d'un appareil : après le dernier contrôle, sinon après la pose.
 * Sans périodicité imposée : aucun (sauf fuite non réparée).
 */
export function computeNextCheck(e: Pick<Equipment, "refrigerant" | "chargeGrams" | "customGwp" | "hermeticallySealed" | "leakDetection" | "lastLeakCheckOn" | "installedOn" | "leakOpen">): string | null {
  const rule = leakRule(e);
  if (e.leakOpen && e.lastLeakCheckOn) return e.lastLeakCheckOn;
  if (!rule.months) return null;
  if (e.lastLeakCheckOn) return nextLeakCheck(e.lastLeakCheckOn, rule.months, { found: false, repaired: false });
  return e.installedOn ? addMonths(e.installedOn, rule.months) : null;
}

async function orgToday(tx: Tx, orgId: string): Promise<string> {
  const [org] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, orgId));
  return localDate(org?.tz ?? "Europe/Paris");
}

export type EquipmentFilter = "tous" | "a-controler" | "fuite" | "hors-service";

export async function listEquipments(
  ctx: Ctx,
  opts: { q?: string; clientId?: string; siteId?: string; filter?: EquipmentFilter; limit?: number } = {},
) {
  assertCan(ctx, "clients.voir");
  return withTenant(ctx.orgId, async (tx) => {
    const today = await orgToday(tx, ctx.orgId);
    const soon = addMonths(today, 1);
    const conds = [isNull(equipments.deletedAt)];
    if (opts.clientId) conds.push(eq(equipments.clientId, opts.clientId));
    if (opts.siteId) conds.push(eq(equipments.siteId, opts.siteId));
    const f = opts.filter ?? "tous";
    if (f === "hors-service") conds.push(eq(equipments.status, "hors_service"));
    else if (!opts.clientId && !opts.siteId) conds.push(eq(equipments.status, "en_service"));
    if (f === "a-controler") conds.push(or(eq(equipments.leakOpen, true), lte(equipments.nextLeakCheckOn, soon))!);
    if (f === "fuite") conds.push(eq(equipments.leakOpen, true));
    const q = opts.q?.trim();
    if (q) {
      const like = `%${escapeLike(q)}%`;
      conds.push(
        or(
          ilike(equipments.brand, like),
          ilike(equipments.model, like),
          ilike(equipments.serial, like),
          ilike(equipments.location, like),
          ilike(clients.displayName, like),
          ilike(sites.city, like),
        )!,
      );
    }
    const rows = await tx
      .select({
        e: equipments,
        clientName: clients.displayName,
        siteLabel: sites.label,
        siteCity: sites.city,
      })
      .from(equipments)
      .innerJoin(clients, eq(clients.id, equipments.clientId))
      .leftJoin(sites, eq(sites.id, equipments.siteId))
      .where(and(...conds))
      .orderBy(sql`${equipments.leakOpen} desc`, sql`${equipments.nextLeakCheckOn} asc nulls last`, asc(clients.displayName))
      .limit(opts.limit ?? 300);
    return { today, rows: rows.map((r) => ({ ...r.e, clientName: r.clientName, siteLabel: r.siteLabel, siteCity: r.siteCity, rule: leakRule(r.e) })) };
  });
}

export async function getEquipment(ctx: Ctx, id: string) {
  assertCan(ctx, "clients.voir");
  return withTenant(ctx.orgId, async (tx) => {
    const [row] = await tx
      .select({ e: equipments, client: clients, site: sites, serialStatus: serialNumbers.status })
      .from(equipments)
      .innerJoin(clients, eq(clients.id, equipments.clientId))
      .leftJoin(sites, eq(sites.id, equipments.siteId))
      .leftJoin(serialNumbers, eq(serialNumbers.id, equipments.serialNumberId))
      .where(and(eq(equipments.id, id), isNull(equipments.deletedAt)));
    if (!row) throw new NotFoundError("Équipement introuvable");
    const history = await tx
      .select({
        id: interventions.id,
        number: interventions.number,
        type: interventions.type,
        status: interventions.status,
        title: interventions.title,
        scheduledStart: interventions.scheduledStart,
        finishedAt: interventions.finishedAt,
        note: interventionEquipments.note,
        leakFound: fluidRecords.leakFound,
        natures: fluidRecords.natures,
        charged: sql<number>`coalesce(${fluidRecords.chargedVirginGrams} + ${fluidRecords.chargedRecycledGrams} + ${fluidRecords.chargedRegeneratedGrams}, 0)::int`,
        recovered: sql<number>`coalesce(${fluidRecords.recoveredTreatmentGrams} + ${fluidRecords.recoveredReuseGrams}, 0)::int`,
      })
      .from(interventionEquipments)
      .innerJoin(interventions, eq(interventions.id, interventionEquipments.interventionId))
      .leftJoin(fluidRecords, and(eq(fluidRecords.interventionId, interventions.id), eq(fluidRecords.equipmentId, id)))
      .where(and(eq(interventionEquipments.equipmentId, id), isNull(interventions.deletedAt)))
      .orderBy(desc(sql`coalesce(${interventions.finishedAt}, ${interventions.scheduledStart}, ${interventions.createdAt})`))
      .limit(100);
    const today = await orgToday(tx, ctx.orgId);
    return { equipment: row.e, client: row.client, site: row.site, history, today, rule: leakRule(row.e) };
  });
}

async function assertClientSite(tx: Tx, clientId: string, siteId: string | null) {
  const [c] = await tx.select({ id: clients.id }).from(clients).where(and(eq(clients.id, clientId), isNull(clients.deletedAt)));
  if (!c) throw new NotFoundError("Client introuvable");
  if (siteId) {
    const [s] = await tx.select({ clientId: sites.clientId }).from(sites).where(and(eq(sites.id, siteId), isNull(sites.deletedAt)));
    if (!s || s.clientId !== clientId) throw new EquipmentError("Ce lieu d'intervention n'appartient pas au client.");
  }
}

/** Création idempotente (id fourni par le téléphone) ou modification. */
export async function saveEquipment(ctx: Ctx, input: EquipmentInput & { id: string }): Promise<{ id: string }> {
  assertCan(ctx, "parc.modifier");
  return withTenant(ctx.orgId, async (tx) => {
    await assertClientSite(tx, input.clientId, input.siteId);
    const [existing] = await tx.select().from(equipments).where(eq(equipments.id, input.id)).for("update");
    const values = {
      clientId: input.clientId,
      siteId: input.siteId,
      kind: input.kind,
      brand: input.brand,
      model: input.model,
      serial: input.serial ? input.serial.toUpperCase() : null,
      location: input.location,
      powerKw: input.powerKw,
      refrigerant: input.refrigerant,
      customGwp: input.customGwp,
      chargeGrams: input.chargeGrams,
      hermeticallySealed: input.hermeticallySealed,
      leakDetection: input.leakDetection,
      installedOn: input.installedOn,
      warrantyUntil: input.warrantyUntil,
      notes: input.notes,
    };
    if (existing) {
      if (existing.deletedAt) throw new NotFoundError("Équipement introuvable");
      const next = computeNextCheck({ ...existing, ...values });
      await tx.update(equipments).set({ ...values, nextLeakCheckOn: next }).where(eq(equipments.id, input.id));
    } else {
      await tx.insert(equipments).values({
        id: input.id,
        orgId: ctx.orgId,
        ...values,
        qrToken: newQrToken(),
        nextLeakCheckOn: computeNextCheck({ ...values, lastLeakCheckOn: null, leakOpen: false }),
        createdBy: ctx.userId,
      });
    }
    return { id: input.id };
  });
}

export async function setEquipmentStatus(ctx: Ctx, id: string, status: "en_service" | "hors_service"): Promise<void> {
  assertCan(ctx, "parc.modifier");
  await withTenant(ctx.orgId, async (tx) => {
    const res = await tx.update(equipments).set({ status }).where(and(eq(equipments.id, id), isNull(equipments.deletedAt))).returning({ id: equipments.id });
    if (res.length === 0) throw new NotFoundError("Équipement introuvable");
  });
}

/** Nouveau jeton (étiquette perdue ou à remplacer) : l'ancien QR code ne fonctionne plus. */
export async function renewQrToken(ctx: Ctx, id: string): Promise<void> {
  assertCan(ctx, "parc.modifier");
  await withTenant(ctx.orgId, (tx) => tx.update(equipments).set({ qrToken: newQrToken() }).where(eq(equipments.id, id)));
}

/** Étiquettes à imprimer (une ou toutes celles d'un client / d'un lieu). */
export async function labelsFor(ctx: Ctx, opts: { ids?: string[]; clientId?: string; siteId?: string }) {
  assertCan(ctx, "clients.voir");
  return withTenant(ctx.orgId, (tx) =>
    tx
      .select({
        id: equipments.id,
        kind: equipments.kind,
        brand: equipments.brand,
        model: equipments.model,
        serial: equipments.serial,
        location: equipments.location,
        refrigerant: equipments.refrigerant,
        chargeGrams: equipments.chargeGrams,
        qrToken: equipments.qrToken,
      })
      .from(equipments)
      .where(
        and(
          isNull(equipments.deletedAt),
          eq(equipments.status, "en_service"),
          opts.ids?.length ? inArray(equipments.id, opts.ids) : undefined,
          opts.clientId ? eq(equipments.clientId, opts.clientId) : undefined,
          opts.siteId ? eq(equipments.siteId, opts.siteId) : undefined,
        ),
      )
      .orderBy(asc(equipments.location), asc(equipments.createdAt))
      .limit(200),
  );
}

/**
 * Page publique du QR code : l'appareil et l'entreprise qui l'entretient, sans nom ni adresse
 * du client (RGPD). Membre connecté de l'entreprise : renvoi vers la fiche complète.
 */
export async function equipmentByQr(token: string) {
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(token)) return null;
  const db = await getDb();
  const [row] = await db
    .select({ id: equipments.id, orgId: equipments.orgId })
    .from(equipments)
    .where(and(eq(equipments.qrToken, token), isNull(equipments.deletedAt)));
  if (!row) return null;
  return withTenant(row.orgId, async (tx) => {
    const [e] = await tx.select().from(equipments).where(eq(equipments.id, row.id));
    const [org] = await tx
      .select({ name: organizations.name, phone: organizations.phone, email: organizations.email, timezone: organizations.timezone })
      .from(organizations)
      .where(eq(organizations.id, row.orgId));
    const [s] = e.siteId ? await tx.select({ city: sites.city }).from(sites).where(eq(sites.id, e.siteId)) : [];
    const [last] = await tx
      .select({ finishedAt: interventions.finishedAt, type: interventions.type })
      .from(interventionEquipments)
      .innerJoin(interventions, eq(interventions.id, interventionEquipments.interventionId))
      .where(and(eq(interventionEquipments.equipmentId, e.id), eq(interventions.status, "terminee")))
      .orderBy(desc(interventions.finishedAt))
      .limit(1);
    return {
      id: e.id,
      orgId: row.orgId,
      kind: e.kind,
      brand: e.brand,
      model: e.model,
      serial: e.serial,
      location: e.location,
      refrigerant: e.refrigerant,
      chargeGrams: e.chargeGrams,
      status: e.status,
      installedOn: e.installedOn,
      lastLeakCheckOn: e.lastLeakCheckOn,
      nextLeakCheckOn: e.nextLeakCheckOn,
      leakOpen: e.leakOpen,
      rule: leakRule(e),
      city: s?.city ?? null,
      lastIntervention: last ?? null,
      company: org,
    };
  });
}

/** Appareils à contrôler (en retard, dans le mois, fuite non réparée). */
export async function leakAlerts(ctx: Ctx) {
  const { rows, today } = await listEquipments(ctx, { filter: "a-controler" });
  return { today, rows };
}

/** Appareils proposés dans une intervention : ceux du lieu, puis ceux du client. */
export async function equipmentOptions(ctx: Ctx, clientId: string) {
  assertCan(ctx, "clients.voir");
  return withTenant(ctx.orgId, (tx) =>
    tx
      .select({
        id: equipments.id,
        siteId: equipments.siteId,
        kind: equipments.kind,
        brand: equipments.brand,
        model: equipments.model,
        serial: equipments.serial,
        location: equipments.location,
        refrigerant: equipments.refrigerant,
      })
      .from(equipments)
      .where(and(eq(equipments.clientId, clientId), isNull(equipments.deletedAt), eq(equipments.status, "en_service")))
      .orderBy(asc(equipments.location), asc(equipments.createdAt)),
  );
}

/**
 * Appareils posés lors d'une sortie de stock (lot E) : une fiche de parc est créée pour
 * chaque numéro de série, à compléter (fluide, charge) par le technicien.
 */
export async function createEquipmentsFromSerials(
  tx: Tx,
  orgId: string,
  userId: string,
  serialIds: string[],
  where: { clientId: string; siteId: string | null; installedOn: string },
): Promise<number> {
  if (serialIds.length === 0) return 0;
  const rows = await tx
    .select({ id: serialNumbers.id, serial: serialNumbers.serial, itemId: serialNumbers.itemId, brand: catalogItems.brand, name: catalogItems.name, reference: catalogItems.reference })
    .from(serialNumbers)
    .innerJoin(catalogItems, eq(catalogItems.id, serialNumbers.itemId))
    .where(inArray(serialNumbers.id, serialIds));
  if (rows.length === 0) return 0;
  const inserted = await tx
    .insert(equipments)
    .values(
      rows.map((r) => ({
        orgId,
        clientId: where.clientId,
        siteId: where.siteId,
        kind: "split_mural" as const,
        brand: r.brand,
        model: r.reference ? `${r.name} (${r.reference})` : r.name,
        serial: r.serial,
        serialNumberId: r.id,
        itemId: r.itemId,
        installedOn: where.installedOn,
        qrToken: newQrToken(),
        createdBy: userId,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: equipments.id });
  return inserted.length;
}

export function canEditParc(ctx: Ctx): boolean {
  return can(ctx, "parc.modifier");
}
