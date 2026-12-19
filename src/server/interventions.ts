/**
 * Lot F — Interventions : planning, rapport, photos, signature, fiches fluides (CERFA 15497*04).
 *
 * Une intervention terminée est numérotée et figée : l'instantané (rapport, fiches, signature,
 * empreintes des photos) est enregistré avec son empreinte SHA-256 ; le PDF est toujours
 * reconstruit à l'identique à partir de cet instantané. Rien n'est modifiable ensuite.
 */
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { getDb, withTenant, type Tx } from "@/db";
import {
  clients,
  companyLogos,
  documents,
  equipments,
  fluidCylinders,
  fluidMovements,
  fluidRecords,
  interventionEquipments,
  interventionPhotos,
  interventionTechnicians,
  interventions,
  maintenanceContracts,
  organizations,
  sites,
  type Client,
  type Equipment,
  type FluidRecord,
  type Intervention,
  type Site,
} from "@/db/schema";
import { companyAddress, identityLine, type MentionsInput } from "@/lib/legal-mentions";
import { formatDate, formatDateTime, localDate, zonedToUtc } from "@/lib/dates";
import { notify, safely } from "./notifications";
import {
  FLUID_NATURES,
  equipmentKindLabel,
  fluidLabel,
  interventionTypeLabel,
  addMonths,
  isLeakCheck,
  leakRule,
  nextLeakCheck,
} from "@/lib/fluids";
import { assertCan, can, ForbiddenError } from "@/lib/permissions";
import { formatPhone } from "@/lib/text";
import type { FluidRecordInput, InterventionInput, InterventionReportInput } from "@/lib/validation";
import { NotFoundError, type Ctx } from "./clients";
import { allocateNumber, loadBundle } from "./settings";
import { allMemberNames, memberNames, teamOptions } from "./members";

export class InterventionError extends Error {}

export const MAX_PHOTOS = 20;
export const MAX_PHOTO_BYTES = 1_500_000;

// ─── Droits ───────────────────────────────────────────────────────────────

function seesAll(ctx: Ctx) {
  return can(ctx, "planning.tous");
}

async function technicianIds(tx: Tx, interventionId: string): Promise<string[]> {
  const rows = await tx.select({ userId: interventionTechnicians.userId }).from(interventionTechnicians).where(eq(interventionTechnicians.interventionId, interventionId));
  return rows.map((r) => r.userId);
}

/** Charge l'intervention si l'utilisateur y a accès (planning de toute l'équipe, ou affecté). */
async function loadAccessible(tx: Tx, ctx: Ctx, id: string, opts: { forUpdate?: boolean } = {}): Promise<{ row: Intervention; techs: string[] }> {
  const q = tx.select().from(interventions).where(and(eq(interventions.id, id), isNull(interventions.deletedAt)));
  const [row] = opts.forUpdate ? await q.for("update") : await q;
  if (!row) throw new NotFoundError("Intervention introuvable");
  const techs = await technicianIds(tx, id);
  if (!seesAll(ctx) && !techs.includes(ctx.userId)) throw new NotFoundError("Intervention introuvable");
  return { row, techs };
}

/** Saisie terrain (rapport, photos, fiches, signature) : affecté avec le droit, ou bureau. */
function assertCanFill(ctx: Ctx, techs: string[]) {
  if (seesAll(ctx)) return;
  if (can(ctx, "interventions.realiser") && techs.includes(ctx.userId)) return;
  throw new ForbiddenError("interventions.realiser");
}

function assertOpen(row: Intervention) {
  if (row.status === "terminee") throw new InterventionError("Intervention terminée : le rapport est verrouillé.");
  if (row.status === "annulee") throw new InterventionError("Intervention annulée.");
}

async function orgTz(tx: Tx, orgId: string): Promise<string> {
  const [o] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, orgId));
  return o?.tz ?? "Europe/Paris";
}

// ─── Planning ─────────────────────────────────────────────────────────────

export type PlanningItem = {
  id: string;
  number: string | null;
  type: string;
  status: Intervention["status"];
  title: string;
  scheduledStart: Date | null;
  scheduledEnd: Date | null;
  clientId: string;
  clientName: string;
  clientPhone: string | null;
  siteLabel: string | null;
  siteCity: string | null;
  siteAddress: string | null;
  latitude: number | null;
  longitude: number | null;
  technicians: { id: string; name: string }[];
  equipmentCount: number;
};

export async function listInterventions(
  ctx: Ctx,
  opts: { from?: Date; to?: Date; technicianId?: string; unscheduled?: boolean; clientId?: string; documentId?: string; equipmentId?: string; status?: Intervention["status"][] } = {},
): Promise<PlanningItem[]> {
  if (!seesAll(ctx)) assertCan(ctx, "interventions.realiser");
  const techFilter = seesAll(ctx) ? opts.technicianId : ctx.userId;
  const rows = await withTenant(ctx.orgId, async (tx) => {
    const conds = [isNull(interventions.deletedAt)];
    if (opts.unscheduled) conds.push(isNull(interventions.scheduledStart));
    if (opts.from) conds.push(gte(interventions.scheduledStart, opts.from));
    if (opts.to) conds.push(lt(interventions.scheduledStart, opts.to));
    if (opts.clientId) conds.push(eq(interventions.clientId, opts.clientId));
    if (opts.documentId) conds.push(eq(interventions.documentId, opts.documentId));
    if (opts.status?.length) conds.push(inArray(interventions.status, opts.status));
    if (techFilter) {
      conds.push(sql`exists (select 1 from ${interventionTechnicians} t where t.intervention_id = ${interventions.id} and t.user_id = ${techFilter})`);
    }
    if (opts.equipmentId) {
      conds.push(sql`exists (select 1 from ${interventionEquipments} ie where ie.intervention_id = ${interventions.id} and ie.equipment_id = ${opts.equipmentId})`);
    }
    const list = await tx
      .select({
        i: interventions,
        clientName: clients.displayName,
        clientPhone: clients.phone,
        siteLabel: sites.label,
        siteCity: sites.city,
        siteLine: sites.addressLine1,
        sitePostal: sites.postalCode,
        latitude: sites.latitude,
        longitude: sites.longitude,
        equipmentCount: sql<number>`(select count(*)::int from ${interventionEquipments} ie where ie.intervention_id = ${interventions.id})`,
      })
      .from(interventions)
      .innerJoin(clients, eq(clients.id, interventions.clientId))
      .leftJoin(sites, eq(sites.id, interventions.siteId))
      .where(and(...conds))
      .orderBy(sql`${interventions.scheduledStart} asc nulls last`, desc(interventions.createdAt))
      .limit(500);
    const ids = list.map((r) => r.i.id);
    const techs = ids.length
      ? await tx.select().from(interventionTechnicians).where(inArray(interventionTechnicians.interventionId, ids))
      : [];
    return { list, techs };
  });
  const names = await memberNames(ctx.orgId, rows.techs.map((t) => t.userId));
  return rows.list.map((r) => ({
    id: r.i.id,
    number: r.i.number,
    type: r.i.type,
    status: r.i.status,
    title: r.i.title,
    scheduledStart: r.i.scheduledStart,
    scheduledEnd: r.i.scheduledEnd,
    clientId: r.i.clientId,
    clientName: r.clientName,
    clientPhone: r.clientPhone,
    siteLabel: r.siteLabel,
    siteCity: r.siteCity,
    siteAddress: r.siteLine ? `${r.siteLine}, ${r.sitePostal} ${r.siteCity}` : null,
    latitude: r.latitude,
    longitude: r.longitude,
    technicians: rows.techs.filter((t) => t.interventionId === r.i.id).map((t) => ({ id: t.userId, name: names.get(t.userId) ?? "?" })),
    equipmentCount: r.equipmentCount,
  }));
}

// ─── Création / planification ─────────────────────────────────────────────

export async function saveIntervention(ctx: Ctx, input: InterventionInput): Promise<{ id: string }> {
  const change = await saveInterventionTx(ctx, input);
  await safely(() => notifyInterventionChange(ctx, change));
  return { id: change.id };
}

type InterventionChange = {
  id: string;
  tz: string;
  client: string;
  title: string | null;
  isNew: boolean;
  before: { start: Date | null; techs: string[] };
  after: { start: Date | null; techs: string[] };
};

function whenLabel(start: Date | null, tz: string): string {
  if (!start) return "Date à fixer";
  return new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: tz }).format(start).replace(/^./, (c) => c.toUpperCase());
}

/** Prévient les techniciens : nouvelle affectation, déplacement, retrait. */
async function notifyInterventionChange(ctx: Ctx, c: InterventionChange): Promise<void> {
  const before = new Set(c.before.techs);
  const after = new Set(c.after.techs);
  const added = c.after.techs.filter((t) => !before.has(t));
  const removed = c.isNew ? [] : c.before.techs.filter((t) => !after.has(t));
  const moved = c.isNew ? [] : c.after.techs.filter((t) => before.has(t) && (c.before.start?.getTime() ?? null) !== (c.after.start?.getTime() ?? null));
  const what = [c.title, c.client].filter(Boolean).join(" · ");
  const url = `/interventions/${c.id}`;
  const stamp = c.after.start?.toISOString() ?? "sans-date";
  if (added.length)
    await notify({ type: "intervention_assignee", orgId: ctx.orgId, to: added, exclude: ctx.userId, title: `Nouvelle intervention : ${c.client}`, body: `${whenLabel(c.after.start, c.tz)}${c.title ? ` · ${c.title}` : ""}`, url, dedupeKey: `affecte:${c.id}:${stamp}` });
  if (moved.length)
    await notify({
      type: "intervention_modifiee",
      orgId: ctx.orgId,
      to: moved,
      exclude: ctx.userId,
      title: `Intervention déplacée : ${c.client}`,
      body: `${c.after.start ? `Nouvelle date : ${whenLabel(c.after.start, c.tz)}` : "Date retirée, à refixer"}${c.before.start ? ` (au lieu de ${whenLabel(c.before.start, c.tz).toLowerCase()})` : ""}.`,
      url,
      dedupeKey: `deplace:${c.id}:${stamp}`,
    });
  if (removed.length)
    await notify({ type: "intervention_modifiee", orgId: ctx.orgId, to: removed, exclude: ctx.userId, title: `Intervention retirée de votre planning`, body: what, url: "/planning", dedupeKey: `retire:${c.id}:${Date.now()}` });
}

async function saveInterventionTx(ctx: Ctx, input: InterventionInput): Promise<InterventionChange> {
  const office = seesAll(ctx);
  if (!office) {
    assertCan(ctx, "interventions.realiser");
    // Un technicien peut créer ses propres interventions (dépannage imprévu), à son nom.
    input = { ...input, technicianIds: [ctx.userId] };
  }
  // Équipe lue avant la transaction (connexion distincte).
  const team = new Set((await teamOptions(ctx.orgId)).map((m) => m.id));
  if (input.technicianIds.some((t) => !team.has(t))) throw new InterventionError("Technicien inconnu.");
  return withTenant(ctx.orgId, async (tx) => {
    const tz = await orgTz(tx, ctx.orgId);
    const [c] = await tx.select({ id: clients.id, name: clients.displayName }).from(clients).where(and(eq(clients.id, input.clientId), isNull(clients.deletedAt)));
    if (!c) throw new NotFoundError("Client introuvable");
    if (input.siteId) {
      const [s] = await tx.select({ clientId: sites.clientId }).from(sites).where(and(eq(sites.id, input.siteId), isNull(sites.deletedAt)));
      if (!s || s.clientId !== input.clientId) throw new InterventionError("Ce lieu n'appartient pas au client.");
    }
    if (input.documentId) {
      const [d] = await tx.select({ clientId: documents.clientId }).from(documents).where(and(eq(documents.id, input.documentId), isNull(documents.deletedAt)));
      if (!d || d.clientId !== input.clientId) throw new InterventionError("Ce devis n'appartient pas au client.");
    }
    if (input.contractId) {
      const [ct] = await tx
        .select({ clientId: maintenanceContracts.clientId })
        .from(maintenanceContracts)
        .where(and(eq(maintenanceContracts.id, input.contractId), isNull(maintenanceContracts.deletedAt)));
      if (!ct || ct.clientId !== input.clientId) throw new InterventionError("Ce contrat n'appartient pas au client.");
    }
    if (input.equipmentIds.length) {
      const eqs = await tx.select({ id: equipments.id, clientId: equipments.clientId }).from(equipments).where(inArray(equipments.id, input.equipmentIds));
      if (eqs.length !== new Set(input.equipmentIds).size || eqs.some((e) => e.clientId !== input.clientId)) {
        throw new InterventionError("Un des équipements n'appartient pas au client.");
      }
    }
    const start = input.start ? zonedToUtc(input.start, tz) : null;
    const end = start ? new Date(start.getTime() + input.durationMinutes * 60_000) : null;

    const [existing] = await tx.select().from(interventions).where(eq(interventions.id, input.id)).for("update");
    let beforeTechs: string[] = [];
    const values = {
      clientId: input.clientId,
      siteId: input.siteId,
      documentId: input.documentId,
      contractId: input.contractId ?? null,
      type: input.type,
      title: input.title,
      instructions: input.instructions,
      scheduledStart: start,
      scheduledEnd: end,
    };
    if (existing) {
      if (existing.deletedAt) throw new NotFoundError("Intervention introuvable");
      const techs = await technicianIds(tx, existing.id);
      beforeTechs = techs;
      if (!office && !techs.includes(ctx.userId)) throw new NotFoundError("Intervention introuvable");
      assertOpen(existing);
      await tx.update(interventions).set(values).where(eq(interventions.id, existing.id));
      if (office) {
        await tx.delete(interventionTechnicians).where(eq(interventionTechnicians.interventionId, existing.id));
      }
    } else {
      await tx.insert(interventions).values({ id: input.id, orgId: ctx.orgId, ...values, createdBy: ctx.userId });
    }
    if (office || !existing) {
      if (input.technicianIds.length) {
        await tx
          .insert(interventionTechnicians)
          .values([...new Set(input.technicianIds)].map((userId) => ({ interventionId: input.id, userId, orgId: ctx.orgId })))
          .onConflictDoNothing();
      }
    }
    // Équipements : on ajoute ceux demandés, on retire ceux décochés (sauf s'ils ont une fiche fluides).
    const current = await tx.select({ equipmentId: interventionEquipments.equipmentId }).from(interventionEquipments).where(eq(interventionEquipments.interventionId, input.id));
    const wanted = new Set(input.equipmentIds);
    const toRemove = current.map((c) => c.equipmentId).filter((e) => !wanted.has(e));
    if (toRemove.length) {
      const withRecord = await tx
        .select({ id: fluidRecords.equipmentId })
        .from(fluidRecords)
        .where(and(eq(fluidRecords.interventionId, input.id), inArray(fluidRecords.equipmentId, toRemove)));
      const keep = new Set(withRecord.map((w) => w.id));
      const drop = toRemove.filter((e) => !keep.has(e));
      if (drop.length) {
        await tx.delete(interventionEquipments).where(and(eq(interventionEquipments.interventionId, input.id), inArray(interventionEquipments.equipmentId, drop)));
      }
    }
    const toAdd = [...wanted].filter((e) => !current.some((c) => c.equipmentId === e));
    if (toAdd.length) {
      await tx.insert(interventionEquipments).values(toAdd.map((equipmentId) => ({ interventionId: input.id, equipmentId, orgId: ctx.orgId }))).onConflictDoNothing();
    }
    return {
      id: input.id,
      tz,
      client: c.name,
      title: input.title,
      isNew: !existing,
      before: { start: existing?.scheduledStart ?? null, techs: beforeTechs },
      after: { start, techs: await technicianIds(tx, input.id) },
    };
  });
}

export async function cancelIntervention(ctx: Ctx, id: string): Promise<void> {
  assertCan(ctx, "planning.tous");
  const info = await withTenant(ctx.orgId, async (tx) => {
    const { row, techs } = await loadAccessible(tx, ctx, id, { forUpdate: true });
    assertOpen(row);
    await tx.update(interventions).set({ status: "annulee" }).where(eq(interventions.id, id));
    const [c] = await tx.select({ name: clients.displayName }).from(clients).where(eq(clients.id, row.clientId));
    return { techs, start: row.scheduledStart, client: c?.name ?? "client", tz: await orgTz(tx, ctx.orgId) };
  });
  await safely(() =>
    notify({
      type: "intervention_modifiee",
      orgId: ctx.orgId,
      to: info.techs,
      exclude: ctx.userId,
      title: `Intervention annulée : ${info.client}`,
      body: info.start ? `Elle était prévue ${whenLabel(info.start, info.tz).toLowerCase()}.` : null,
      url: `/interventions/${id}`,
      dedupeKey: `annule:${id}`,
    }),
  );
}

/** Ajoute un appareil (par ex. créé sur place) à l'intervention. */
export async function linkEquipment(ctx: Ctx, interventionId: string, equipmentId: string): Promise<void> {
  await withTenant(ctx.orgId, async (tx) => {
    const { row, techs } = await loadAccessible(tx, ctx, interventionId, { forUpdate: true });
    assertCanFill(ctx, techs);
    assertOpen(row);
    const [e] = await tx.select({ clientId: equipments.clientId }).from(equipments).where(and(eq(equipments.id, equipmentId), isNull(equipments.deletedAt)));
    if (!e || e.clientId !== row.clientId) throw new InterventionError("Cet équipement n'appartient pas au client.");
    await tx.insert(interventionEquipments).values({ interventionId, equipmentId, orgId: ctx.orgId }).onConflictDoNothing();
  });
}

export async function unlinkEquipment(ctx: Ctx, interventionId: string, equipmentId: string): Promise<void> {
  await withTenant(ctx.orgId, async (tx) => {
    const { row, techs } = await loadAccessible(tx, ctx, interventionId, { forUpdate: true });
    assertCanFill(ctx, techs);
    assertOpen(row);
    await tx.delete(fluidRecords).where(and(eq(fluidRecords.interventionId, interventionId), eq(fluidRecords.equipmentId, equipmentId)));
    await tx.delete(interventionEquipments).where(and(eq(interventionEquipments.interventionId, interventionId), eq(interventionEquipments.equipmentId, equipmentId)));
  });
}

// ─── Détail ───────────────────────────────────────────────────────────────

export async function getIntervention(ctx: Ctx, id: string) {
  const data = await withTenant(ctx.orgId, async (tx) => {
    const { row, techs } = await loadAccessible(tx, ctx, id);
    const [client] = await tx.select().from(clients).where(eq(clients.id, row.clientId));
    const [site] = row.siteId ? await tx.select().from(sites).where(eq(sites.id, row.siteId)) : [null];
    const [doc] = row.documentId
      ? await tx.select({ id: documents.id, type: documents.type, number: documents.number }).from(documents).where(eq(documents.id, row.documentId))
      : [null];
    const eqs = await tx
      .select({ e: equipments, note: interventionEquipments.note })
      .from(interventionEquipments)
      .innerJoin(equipments, eq(equipments.id, interventionEquipments.equipmentId))
      .where(eq(interventionEquipments.interventionId, id))
      .orderBy(asc(equipments.location), asc(equipments.createdAt));
    const records = await tx.select().from(fluidRecords).where(eq(fluidRecords.interventionId, id));
    const photos = await tx
      .select({ id: interventionPhotos.id, caption: interventionPhotos.caption, width: interventionPhotos.width, height: interventionPhotos.height, createdAt: interventionPhotos.createdAt })
      .from(interventionPhotos)
      .where(and(eq(interventionPhotos.interventionId, id), isNull(interventionPhotos.deletedAt)))
      .orderBy(asc(interventionPhotos.createdAt));
    const cylinders = await tx
      .select({ id: fluidCylinders.id, identifier: fluidCylinders.identifier, refrigerant: fluidCylinders.refrigerant, kind: fluidCylinders.kind })
      .from(fluidCylinders)
      .where(and(eq(fluidCylinders.status, "en_service"), isNull(fluidCylinders.deletedAt)))
      .orderBy(asc(fluidCylinders.identifier));
    const [org] = await tx.select({ tz: organizations.timezone, certificate: organizations.fluidCapacityCertificate, siret: organizations.siret }).from(organizations).where(eq(organizations.id, ctx.orgId));
    const bundle = await loadBundle(tx, ctx.orgId);
    return { row, techs, client, site, doc, eqs, records, photos, cylinders, org, settings: bundle.settings };
  });
  const names = await memberNames(ctx.orgId, [...data.techs, data.row.finishedBy]);
  const { signature, snapshot, ...intervention } = data.row;
  void snapshot;
  return {
    intervention: { ...intervention, hasSignature: !!signature },
    technicians: data.techs.map((t) => ({ id: t, name: names.get(t) ?? "?" })),
    finishedByName: data.row.finishedBy ? (names.get(data.row.finishedBy) ?? null) : null,
    client: data.client,
    site: data.site,
    document: data.doc,
    equipments: data.eqs.map((x) => ({ ...x.e, note: x.note, rule: leakRule(x.e), record: data.records.find((r) => r.equipmentId === x.e.id) ?? null })),
    photos: data.photos,
    cylinders: data.cylinders,
    timezone: data.org?.tz ?? "Europe/Paris",
    canFill: (seesAll(ctx) || (can(ctx, "interventions.realiser") && data.techs.includes(ctx.userId))) && data.row.status !== "terminee" && data.row.status !== "annulee",
    canPlan: seesAll(ctx) && data.row.status !== "terminee" && data.row.status !== "annulee",
    fluidReady: { certificate: data.org?.certificate ?? null, detectorId: data.settings.leakDetectorId, detectorCheckedOn: data.settings.leakDetectorCheckedOn, siret: data.org?.siret ?? null },
  };
}

export type InterventionDetail = Awaited<ReturnType<typeof getIntervention>>;

// ─── Saisie terrain ───────────────────────────────────────────────────────

export async function startIntervention(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.orgId, async (tx) => {
    const { row, techs } = await loadAccessible(tx, ctx, id, { forUpdate: true });
    assertCanFill(ctx, techs);
    assertOpen(row);
    if (row.status === "planifiee") await tx.update(interventions).set({ status: "en_cours", startedAt: new Date() }).where(eq(interventions.id, id));
  });
}

export async function saveReport(ctx: Ctx, input: InterventionReportInput): Promise<void> {
  await withTenant(ctx.orgId, async (tx) => {
    const { row, techs } = await loadAccessible(tx, ctx, input.id, { forUpdate: true });
    assertCanFill(ctx, techs);
    assertOpen(row);
    await tx
      .update(interventions)
      .set({
        report: input.report,
        recommendations: input.recommendations,
        ...(row.status === "planifiee" ? { status: "en_cours" as const, startedAt: new Date() } : {}),
      })
      .where(eq(interventions.id, input.id));
    for (const n of input.equipmentNotes) {
      await tx
        .update(interventionEquipments)
        .set({ note: n.note })
        .where(and(eq(interventionEquipments.interventionId, input.id), eq(interventionEquipments.equipmentId, n.equipmentId)));
    }
  });
}

export async function saveFluidRecord(ctx: Ctx, input: FluidRecordInput): Promise<void> {
  await withTenant(ctx.orgId, async (tx) => {
    const { row, techs } = await loadAccessible(tx, ctx, input.interventionId, { forUpdate: true });
    assertCanFill(ctx, techs);
    assertOpen(row);
    const [link] = await tx
      .select({ e: equipments })
      .from(interventionEquipments)
      .innerJoin(equipments, eq(equipments.id, interventionEquipments.equipmentId))
      .where(and(eq(interventionEquipments.interventionId, input.interventionId), eq(interventionEquipments.equipmentId, input.equipmentId)));
    if (!link) throw new InterventionError("Ajoutez d'abord cet équipement à l'intervention.");
    if (!link.e.refrigerant) throw new InterventionError("Renseignez le fluide et la charge de l'équipement avant la fiche fluides.");
    const charged = input.chargedVirgin + input.chargedRecycled + input.chargedRegenerated;
    const recovered = input.recoveredTreatment + input.recoveredReuse;
    const chargeFluid = input.newRefrigerant ?? link.e.refrigerant;
    if (input.chargeCylinderId) {
      const [c] = await tx.select().from(fluidCylinders).where(and(eq(fluidCylinders.id, input.chargeCylinderId), isNull(fluidCylinders.deletedAt)));
      if (!c || c.status !== "en_service") throw new InterventionError("Bouteille de charge introuvable ou plus en service.");
      if (c.refrigerant.toLowerCase() !== chargeFluid.toLowerCase()) throw new InterventionError(`La bouteille ${c.identifier} contient du ${c.refrigerant}, pas du ${chargeFluid}.`);
    }
    if (input.recoveryCylinderId) {
      const [c] = await tx.select().from(fluidCylinders).where(and(eq(fluidCylinders.id, input.recoveryCylinderId), isNull(fluidCylinders.deletedAt)));
      if (!c || c.status !== "en_service" || c.kind !== "recuperation") throw new InterventionError("Choisissez une bouteille de récupération en service.");
    }
    if (charged === 0 && input.chargeCylinderId) input = { ...input, chargeCylinderId: null };
    if (recovered === 0 && input.recoveryCylinderId) input = { ...input, recoveryCylinderId: null };
    const values = {
      natures: input.natures,
      natureOther: input.natures.includes("autre") ? input.natureOther : null,
      leakFound: input.leakFound,
      leakLocation: input.leakFound ? input.leakLocation : null,
      leakRepaired: input.leakFound ? input.leakRepaired : false,
      chargedVirginGrams: input.chargedVirgin,
      chargedRecycledGrams: input.chargedRecycled,
      chargedRegeneratedGrams: input.chargedRegenerated,
      newRefrigerant: input.newRefrigerant,
      recoveredTreatmentGrams: input.recoveredTreatment,
      recoveredReuseGrams: input.recoveredReuse,
      bsffNumber: input.bsffNumber,
      chargeCylinderId: input.chargeCylinderId,
      recoveryCylinderId: input.recoveryCylinderId,
      containerIds: input.containerIds,
      wasteUnCode: input.wasteUnCode,
      wasteDestination: input.wasteDestination,
      observations: input.observations,
    };
    await tx
      .insert(fluidRecords)
      .values({ orgId: ctx.orgId, interventionId: input.interventionId, equipmentId: input.equipmentId, ...values })
      .onConflictDoUpdate({ target: [fluidRecords.orgId, fluidRecords.interventionId, fluidRecords.equipmentId], set: values });
    if (row.status === "planifiee") await tx.update(interventions).set({ status: "en_cours", startedAt: new Date() }).where(eq(interventions.id, row.id));
  });
}

export async function deleteFluidRecord(ctx: Ctx, interventionId: string, equipmentId: string): Promise<void> {
  await withTenant(ctx.orgId, async (tx) => {
    const { row, techs } = await loadAccessible(tx, ctx, interventionId, { forUpdate: true });
    assertCanFill(ctx, techs);
    assertOpen(row);
    await tx.delete(fluidRecords).where(and(eq(fluidRecords.interventionId, interventionId), eq(fluidRecords.equipmentId, equipmentId)));
  });
}

/** Dimensions d'un JPEG (marqueur SOF) ; null si ce n'est pas un JPEG valide. */
export function jpegSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

/** Photo JPEG déjà réduite sur le téléphone. Idempotent sur l'id (renvoi après coupure réseau). */
export async function addPhoto(ctx: Ctx, input: { id: string; interventionId: string; data: Buffer; caption: string | null }): Promise<void> {
  if (input.data.length > MAX_PHOTO_BYTES) throw new InterventionError("Photo trop lourde (1,5 Mo maximum après réduction).");
  const size = jpegSize(input.data);
  if (!size) throw new InterventionError("Format de photo non reconnu (JPEG attendu).");
  await withTenant(ctx.orgId, async (tx) => {
    const { row, techs } = await loadAccessible(tx, ctx, input.interventionId, { forUpdate: true });
    assertCanFill(ctx, techs);
    assertOpen(row);
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(interventionPhotos)
      .where(and(eq(interventionPhotos.interventionId, input.interventionId), isNull(interventionPhotos.deletedAt)));
    if (n >= MAX_PHOTOS) throw new InterventionError(`${MAX_PHOTOS} photos maximum par intervention.`);
    await tx
      .insert(interventionPhotos)
      .values({
        id: input.id,
        orgId: ctx.orgId,
        interventionId: input.interventionId,
        caption: input.caption,
        mime: "image/jpeg",
        data: input.data,
        width: size.width,
        height: size.height,
        sha256: createHash("sha256").update(input.data).digest("hex"),
        createdBy: ctx.userId,
      })
      .onConflictDoNothing({ target: interventionPhotos.id });
  });
}

export async function removePhoto(ctx: Ctx, interventionId: string, photoId: string): Promise<void> {
  await withTenant(ctx.orgId, async (tx) => {
    const { row, techs } = await loadAccessible(tx, ctx, interventionId, { forUpdate: true });
    assertCanFill(ctx, techs);
    assertOpen(row);
    await tx.delete(interventionPhotos).where(and(eq(interventionPhotos.id, photoId), eq(interventionPhotos.interventionId, interventionId)));
  });
}

export async function photoData(ctx: Ctx, interventionId: string, photoId: string) {
  return withTenant(ctx.orgId, async (tx) => {
    await loadAccessible(tx, ctx, interventionId);
    const [p] = await tx
      .select({ data: interventionPhotos.data, mime: interventionPhotos.mime })
      .from(interventionPhotos)
      .where(and(eq(interventionPhotos.id, photoId), eq(interventionPhotos.interventionId, interventionId)));
    if (!p) throw new NotFoundError("Photo introuvable");
    return p;
  });
}

export async function signIntervention(
  ctx: Ctx,
  id: string,
  input: { signerName: string | null; image: Buffer | null; clientAbsent: boolean },
): Promise<void> {
  if (!input.clientAbsent) {
    if (!input.signerName?.trim()) throw new InterventionError("Indiquez le nom de la personne qui signe.");
    if (!input.image || input.image.length < 100 || input.image.length > 400_000 || input.image.subarray(1, 4).toString() !== "PNG") {
      throw new InterventionError("Signature manquante.");
    }
  }
  await withTenant(ctx.orgId, async (tx) => {
    const { row, techs } = await loadAccessible(tx, ctx, id, { forUpdate: true });
    assertCanFill(ctx, techs);
    assertOpen(row);
    await tx
      .update(interventions)
      .set(
        input.clientAbsent
          ? { clientAbsent: true, signerName: null, signature: null, signedAt: null }
          : { clientAbsent: false, signerName: input.signerName!.trim(), signature: input.image, signedAt: new Date() },
      )
      .where(eq(interventions.id, id));
  });
}

export async function signatureImage(ctx: Ctx, id: string): Promise<Buffer | null> {
  return withTenant(ctx.orgId, async (tx) => {
    const { row } = await loadAccessible(tx, ctx, id);
    return row.signature ?? null;
  });
}

// ─── Clôture : numéro, instantané, registre, parc ─────────────────────────

export type CerfaSheet = {
  date: string;
  operator: { name: string; siret: string | null; certificate: string | null; certificateBody: string | null; technician: string };
  holder: { name: string; address: string; identifier: string };
  equipment: { label: string; brandModel: string; reference: string | null; refrigerant: string; chargeKg: string | null; tco2e: string | null; category: string | null };
  natures: string[];
  natureOther: string | null;
  detector: { id: string | null; checkedOn: string | null };
  leakDetection: boolean;
  periodicity: string;
  leakFound: boolean;
  leakLocation: string | null;
  leakRepaired: boolean;
  charged: { virgin: string; recycled: string; regenerated: string; total: string; newRefrigerant: string | null };
  recovered: { treatment: string; reuse: string; total: string; bsff: string | null };
  containers: string | null;
  wasteUnCode: string | null;
  wasteDestination: string | null;
  observations: string | null;
  signedBy: string | null;
};

export type InterventionSnapshot = {
  number: string;
  type: string;
  title: string;
  instructions: string | null;
  company: { name: string; addressLines: string[]; contactLines: string[]; logo: { data: string; format: "png" | "jpg"; width: number; height: number } | null };
  footer: string[];
  style: { primaryColor: string; accentColor: string; font: "helvetica" | "times" };
  client: { name: string; lines: string[] };
  site: { label: string; lines: string[] } | null;
  documentNumber: string | null;
  technicians: string[];
  scheduled: string | null;
  started: string | null;
  finished: string;
  report: string | null;
  recommendations: string | null;
  equipments: { label: string; serial: string | null; location: string | null; fluid: string | null; note: string | null; leakCheck: string | null }[];
  photos: { id: string; sha256: string; caption: string | null; width: number; height: number }[];
  signature: { name: string; at: string; image: string } | null;
  clientAbsent: boolean;
  cerfa: CerfaSheet[];
};

const kg = (g: number) => `${(g / 1000).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} kg`;

function equipmentLabel(e: Equipment): string {
  return [equipmentKindLabel(e.kind), [e.brand, e.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
}

function holderOf(c: Client): CerfaSheet["holder"] {
  const address = [c.addressLine1, c.addressLine2, [c.postalCode, c.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const identifier =
    c.type === "professionnel" ? (c.siret ? `SIRET ${c.siret}` : "SIRET non renseigné") : `Particulier : ${[c.lastName?.toUpperCase(), c.firstName].filter(Boolean).join(" ")}`;
  return { name: c.displayName, address, identifier };
}

/** Points bloquants avant de terminer (affichés au technicien). */
export function finishBlockers(d: {
  report: string | null;
  clientAbsent: boolean;
  hasSignature: boolean;
  records: Pick<FluidRecord, "natures">[];
  certificate: string | null;
  siret: string | null;
  detectorId: string | null;
  equipmentsWithoutFluid: string[];
}): string[] {
  const out: string[] = [];
  if (!d.report?.trim()) out.push("Rédigez le rapport (travaux réalisés).");
  if (!d.clientAbsent && !d.hasSignature) out.push("Faites signer le client, ou indiquez qu'il est absent.");
  if (d.records.length) {
    if (!d.certificate) out.push("Fiche fluides : renseignez le n° d'attestation de capacité de l'entreprise (Fluides › Réglages).");
    if (!d.siret) out.push("Fiche fluides : renseignez le SIRET de l'entreprise (Réglages › Entreprise).");
    if (!d.detectorId && d.records.some((r) => isLeakCheck(r.natures))) out.push("Fiche fluides : renseignez le détecteur de fuite utilisé (Fluides › Réglages).");
  }
  for (const e of d.equipmentsWithoutFluid) out.push(`Fiche fluides : fluide ou charge manquant pour « ${e} ».`);
  return out;
}

/** `opts.at` : date de fin imposée (données de démonstration uniquement). */
export async function finishIntervention(ctx: Ctx, id: string, opts: { at?: Date } = {}): Promise<{ number: string }> {
  // Noms de l'équipe lus avant la transaction (connexion distincte).
  const names = await allMemberNames(ctx.orgId);
  return withTenant(ctx.orgId, async (tx) => {
    const { row, techs } = await loadAccessible(tx, ctx, id, { forUpdate: true });
    assertCanFill(ctx, techs);
    assertOpen(row);
    const bundle = await loadBundle(tx, ctx.orgId);
    const { org, settings: s } = bundle;
    const tz = org.timezone;
    const [client] = await tx.select().from(clients).where(eq(clients.id, row.clientId));
    const [site] = row.siteId ? await tx.select().from(sites).where(eq(sites.id, row.siteId)) : [null as Site | null];
    const links = await tx
      .select({ e: equipments, note: interventionEquipments.note })
      .from(interventionEquipments)
      .innerJoin(equipments, eq(equipments.id, interventionEquipments.equipmentId))
      .where(eq(interventionEquipments.interventionId, id))
      .orderBy(asc(equipments.location), asc(equipments.createdAt));
    const records = await tx.select().from(fluidRecords).where(eq(fluidRecords.interventionId, id));
    const photos = await tx
      .select({ id: interventionPhotos.id, sha256: interventionPhotos.sha256, caption: interventionPhotos.caption, width: interventionPhotos.width, height: interventionPhotos.height })
      .from(interventionPhotos)
      .where(and(eq(interventionPhotos.interventionId, id), isNull(interventionPhotos.deletedAt)))
      .orderBy(asc(interventionPhotos.createdAt));

    const recordEquipments = links.filter((l) => records.some((r) => r.equipmentId === l.e.id));
    const blockers = finishBlockers({
      report: row.report,
      clientAbsent: row.clientAbsent,
      hasSignature: !!row.signature,
      records,
      certificate: org.fluidCapacityCertificate,
      siret: org.siret,
      detectorId: s.leakDetectorId,
      equipmentsWithoutFluid: recordEquipments.filter((l) => !l.e.refrigerant || l.e.chargeGrams == null).map((l) => equipmentLabel(l.e)),
    });
    if (blockers.length) throw new InterventionError(blockers.join(" "));

    const now = opts.at ?? new Date();
    const today = localDate(tz, now);
    const number = await allocateNumber(tx, ctx.orgId, "intervention", now, tz);
    const technicianNames = techs.map((t) => names.get(t) ?? "?");
    const finisher = names.get(ctx.userId) ?? "";
    const [logoRow] = bundle.logo ? await tx.select().from(companyLogos).where(eq(companyLogos.orgId, ctx.orgId)) : [];
    const mentions: MentionsInput = { org, settings: s };
    const address = companyAddress(org);
    const holder = holderOf(client);

    const cerfa: CerfaSheet[] = records.map((r) => {
      const e = links.find((l) => l.e.id === r.equipmentId)!.e;
      const rule = leakRule(e);
      const total = r.chargedVirginGrams + r.chargedRecycledGrams + r.chargedRegeneratedGrams;
      const rec = r.recoveredTreatmentGrams + r.recoveredReuseGrams;
      return {
        date: formatDate(now, tz),
        operator: { name: s.tradeName ?? org.name, siret: org.siret, certificate: org.fluidCapacityCertificate, certificateBody: s.fluidCertificateBody, technician: finisher },
        holder,
        equipment: {
          label: equipmentLabel(e),
          brandModel: [e.brand, e.model].filter(Boolean).join(" ") || equipmentKindLabel(e.kind),
          reference: [e.serial && `N° de série ${e.serial}`, e.location].filter(Boolean).join(", ") || null,
          refrigerant: fluidLabel(e.refrigerant),
          chargeKg: e.chargeGrams != null ? kg(e.chargeGrams) : null,
          tco2e: rule.tco2e != null && (rule.category === "hfc" || rule.category === "hcfc") ? `${rule.tco2e.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} t éq. CO2` : null,
          category: rule.category,
        },
        natures: r.natures.map((n) => FLUID_NATURES.find((x) => x.key === n)?.label ?? n),
        natureOther: r.natureOther,
        detector: { id: s.leakDetectorId, checkedOn: s.leakDetectorCheckedOn ? formatDate(s.leakDetectorCheckedOn, "UTC") : null },
        leakDetection: e.leakDetection,
        periodicity: rule.months ? `${rule.months} mois` : "Pas de contrôle périodique imposé",
        leakFound: r.leakFound,
        leakLocation: r.leakLocation,
        leakRepaired: r.leakRepaired,
        charged: {
          virgin: kg(r.chargedVirginGrams),
          recycled: kg(r.chargedRecycledGrams),
          regenerated: kg(r.chargedRegeneratedGrams),
          total: kg(total),
          newRefrigerant: r.newRefrigerant ? fluidLabel(r.newRefrigerant) : null,
        },
        recovered: { treatment: kg(r.recoveredTreatmentGrams), reuse: kg(r.recoveredReuseGrams), total: kg(rec), bsff: r.bsffNumber },
        containers: r.containerIds,
        wasteUnCode: r.wasteUnCode,
        wasteDestination: r.wasteDestination,
        observations: r.observations,
        signedBy: row.clientAbsent ? null : row.signerName,
      };
    });

    const snapshot: InterventionSnapshot = {
      number,
      type: interventionTypeLabel(row.type),
      title: row.title,
      instructions: row.instructions,
      company: {
        name: s.tradeName ?? org.name,
        addressLines: address ? [address] : [],
        contactLines: [org.phone ? `Tél. ${formatPhone(org.phone)}` : null, org.email, s.website].filter(Boolean) as string[],
        logo: logoRow ? { data: logoRow.data.toString("base64"), format: logoRow.mime === "image/png" ? "png" : "jpg", width: logoRow.width, height: logoRow.height } : null,
      },
      footer: [identityLine(mentions), org.fluidCapacityCertificate ? `Attestation de capacité n° ${org.fluidCapacityCertificate}${s.fluidCertificateBody ? ` (${s.fluidCertificateBody})` : ""}` : null].filter(Boolean) as string[],
      style: { primaryColor: s.primaryColor, accentColor: s.accentColor, font: s.font },
      client: { name: client.displayName, lines: [client.addressLine1, client.addressLine2, [client.postalCode, client.city].filter(Boolean).join(" "), client.phone ? `Tél. ${formatPhone(client.phone)}` : null].filter(Boolean) as string[] },
      site: site ? { label: site.label, lines: [site.addressLine1, site.addressLine2, `${site.postalCode} ${site.city}`].filter(Boolean) as string[] } : null,
      documentNumber: null,
      technicians: technicianNames,
      scheduled: row.scheduledStart ? formatDateTime(row.scheduledStart, tz) : null,
      started: row.startedAt ? formatDateTime(row.startedAt, tz) : null,
      finished: formatDateTime(now, tz),
      report: row.report,
      recommendations: row.recommendations,
      equipments: links.map((l) => {
        const rec = records.find((r) => r.equipmentId === l.e.id);
        return {
          label: equipmentLabel(l.e),
          serial: l.e.serial,
          location: l.e.location,
          fluid: l.e.refrigerant ? `${fluidLabel(l.e.refrigerant)}${l.e.chargeGrams != null ? `, ${kg(l.e.chargeGrams)}` : ""}` : null,
          note: l.note,
          leakCheck: rec && isLeakCheck(rec.natures) ? (rec.leakFound ? (rec.leakRepaired ? "Fuite constatée et réparée" : "Fuite constatée, réparation à faire") : "Contrôle d'étanchéité : pas de fuite") : null,
        };
      }),
      photos,
      signature: row.signature && !row.clientAbsent ? { name: row.signerName ?? "", at: row.signedAt ? formatDateTime(row.signedAt, tz) : formatDateTime(now, tz), image: row.signature.toString("base64") } : null,
      clientAbsent: row.clientAbsent,
      cerfa,
    };
    if (row.documentId) {
      const [d] = await tx.select({ number: documents.number }).from(documents).where(eq(documents.id, row.documentId));
      snapshot.documentNumber = d?.number ?? null;
    }
    const sha = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");

    await tx
      .update(interventions)
      .set({ status: "terminee", number, finishedAt: now, finishedBy: ctx.userId, startedAt: row.startedAt ?? now, snapshot, snapshotSha256: sha })
      .where(eq(interventions.id, id));

    // Parc : dernière intervention, contrôles d'étanchéité, démontage, changement de fluide
    for (const l of links) {
      const r = records.find((x) => x.equipmentId === l.e.id);
      const patch: Partial<Equipment> = { lastServiceOn: today };
      if (r) {
        if (r.newRefrigerant) patch.refrigerant = r.newRefrigerant;
        if (r.natures.includes("demantelement")) patch.status = "hors_service";
        if (isLeakCheck(r.natures) || r.leakFound) {
          const rule = leakRule({ ...l.e, ...patch });
          patch.lastLeakCheckOn = today;
          patch.leakOpen = r.leakFound && !r.leakRepaired;
          patch.nextLeakCheckOn = nextLeakCheck(today, rule.months, { found: r.leakFound, repaired: r.leakRepaired });
        }
      }
      if (!l.e.installedOn && (row.type === "installation" || row.type === "mise_en_service")) patch.installedOn = today;
      await tx.update(equipments).set(patch).where(eq(equipments.id, l.e.id));
    }

    // Contrat d'entretien : visite faite, prochaine visite calculée
    if (row.contractId) {
      const [ct] = await tx.select().from(maintenanceContracts).where(eq(maintenanceContracts.id, row.contractId));
      if (ct) {
        await tx
          .update(maintenanceContracts)
          .set({ lastVisitOn: today, nextVisitOn: addMonths(today, ct.visitEveryMonths) })
          .where(eq(maintenanceContracts.id, ct.id));
      }
    }

    // Registre des fluides : charges et récupérations de chaque fiche
    const moves: (typeof fluidMovements.$inferInsert)[] = [];
    for (const r of records) {
      const e = links.find((l) => l.e.id === r.equipmentId)!.e;
      const chargeFluid = r.newRefrigerant ?? e.refrigerant!;
      const base = { orgId: ctx.orgId, on: today, interventionId: id, fluidRecordId: r.id, equipmentId: e.id, reference: number, createdBy: ctx.userId };
      const charges: [number, "vierge" | "recycle" | "regenere"][] = [
        [r.chargedVirginGrams, "vierge"],
        [r.chargedRecycledGrams, "recycle"],
        [r.chargedRegeneratedGrams, "regenere"],
      ];
      for (const [g, quality] of charges) {
        if (g > 0) moves.push({ ...base, kind: "charge", quality, refrigerant: chargeFluid, grams: g, cylinderId: r.chargeCylinderId });
      }
      if (r.recoveredTreatmentGrams > 0) moves.push({ ...base, kind: "recuperation", quality: "dechet", refrigerant: e.refrigerant!, grams: r.recoveredTreatmentGrams, cylinderId: r.recoveryCylinderId, reference: r.bsffNumber ?? number });
      if (r.recoveredReuseGrams > 0) moves.push({ ...base, kind: "recuperation", quality: "recycle", refrigerant: e.refrigerant!, grams: r.recoveredReuseGrams, cylinderId: r.recoveryCylinderId });
    }
    if (moves.length) await tx.insert(fluidMovements).values(moves);
    return { number };
  });
}

// ─── PDF et partage ───────────────────────────────────────────────────────

export async function interventionForPdf(ctx: Ctx, id: string): Promise<{ snapshot: InterventionSnapshot; sha256: string; photos: Map<string, Buffer> }> {
  return withTenant(ctx.orgId, async (tx) => {
    const { row } = await loadAccessible(tx, ctx, id);
    if (row.status !== "terminee" || !row.snapshot) throw new InterventionError("Le rapport PDF est disponible une fois l'intervention terminée.");
    return { snapshot: row.snapshot as InterventionSnapshot, sha256: row.snapshotSha256!, photos: await loadPhotos(tx, row.snapshot as InterventionSnapshot) };
  });
}

async function loadPhotos(tx: Tx, snap: InterventionSnapshot): Promise<Map<string, Buffer>> {
  const ids = snap.photos.map((p) => p.id);
  if (!ids.length) return new Map();
  const rows = await tx.select({ id: interventionPhotos.id, data: interventionPhotos.data, sha256: interventionPhotos.sha256 }).from(interventionPhotos).where(inArray(interventionPhotos.id, ids));
  // Une photo modifiée après coup (empreinte différente) n'est pas imprimée.
  return new Map(rows.filter((r) => snap.photos.find((p) => p.id === r.id)?.sha256 === r.sha256).map((r) => [r.id, r.data]));
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

const SHARE_DAYS = 60;

export async function createInterventionShareLink(ctx: Ctx, id: string): Promise<string> {
  return withTenant(ctx.orgId, async (tx) => {
    const { row } = await loadAccessible(tx, ctx, id, { forUpdate: true });
    if (row.status !== "terminee") throw new InterventionError("Terminez l'intervention avant d'envoyer le rapport.");
    const token = randomBytes(24).toString("base64url");
    await tx
      .update(interventions)
      .set({ shareTokenHash: hashToken(token), shareExpiresAt: new Date(Date.now() + SHARE_DAYS * 86_400_000) })
      .where(eq(interventions.id, id));
    return token;
  });
}

export async function sharedInterventionPdfData(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const db = await getDb();
  const [ref] = await db
    .select({ orgId: interventions.orgId, id: interventions.id, expires: interventions.shareExpiresAt })
    .from(interventions)
    .where(and(eq(interventions.shareTokenHash, hashToken(token)), isNull(interventions.deletedAt)));
  if (!ref || !ref.expires || ref.expires < new Date()) return null;
  return withTenant(ref.orgId, async (tx) => {
    const [row] = await tx.select().from(interventions).where(eq(interventions.id, ref.id));
    if (!row?.snapshot) return null;
    const snapshot = row.snapshot as InterventionSnapshot;
    return { orgId: ref.orgId, snapshot, sha256: row.snapshotSha256!, photos: await loadPhotos(tx, snapshot) };
  });
}

// ─── Petits utilitaires pour les pages ────────────────────────────────────

/** Interventions d'un client, d'un équipement ou d'un devis (fiches liées). */
export async function interventionsFor(ctx: Ctx, opts: { clientId?: string; documentId?: string; equipmentId?: string }) {
  if (!seesAll(ctx) && !can(ctx, "interventions.realiser")) return [];
  return listInterventions(ctx, opts);
}

export function isInterventionError(err: unknown): err is InterventionError {
  return err instanceof InterventionError;
}

