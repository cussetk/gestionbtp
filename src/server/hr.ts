/**
 * RH : pièces suivies (attestations, habilitations…), fiche salarié, coûts horaires, congés,
 * registre unique du personnel.
 *
 * Données personnelles : seules les personnes ayant le droit « rh.gerer » voient les dossiers ;
 * chacun voit les siens (Mon espace). Les pièces d'identité sont vérifiées sans copie par défaut.
 */
import "server-only";
import { createHash } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNull, lte, ne } from "drizzle-orm";
import { getDb, withTenant, type Tx } from "@/db";
import { assets, complianceDocumentFiles, complianceDocuments, employeeProfiles, leaveRequests, memberCosts, memberRates, memberships, organizations, users } from "@/db/schema";
import { formatIsoDate, localDate } from "@/lib/dates";
import {
  defaultExpiry,
  LEAVE_KINDS,
  type LeaveKind,
  docChecklist,
  docStatus,
  docType,
  expectedDocs,
  leaveDaysInPeriod,
  leaveDaysX10,
  leaveYear,
  loadedHourlyCents,
  type DocStatus,
} from "@/lib/hr";
import { assertCan, can, ForbiddenError } from "@/lib/permissions";
import type { ComplianceDocInput, EmployeeProfileInput, LeaveInput, MemberRateInput } from "@/lib/validation";
import { NotFoundError, type Ctx } from "./clients";
import { memberNames } from "./members";
import { notify, notifyOrg, safely } from "./notifications";

export class HrError extends Error {
  constructor(
    message: string,
    public field?: string,
  ) {
    super(message);
  }
}

export const MAX_DOC_FILE = 6 * 1024 * 1024;
const DOC_MIMES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

// ─── Membres (lecture avec la connexion principale, filtrée par entreprise) ─

export type TeamMember = {
  userId: string;
  fullName: string;
  role: "proprietaire" | "membre";
  kind: "salarie" | "sous_traitant";
  active: boolean;
  canLogin: boolean;
  permissions: string[];
};

export async function teamMembers(orgId: string): Promise<TeamMember[]> {
  const db = await getDb();
  const rows = await db
    .select({
      userId: users.id,
      fullName: users.fullName,
      role: memberships.role,
      kind: memberships.kind,
      active: memberships.active,
      canLogin: memberships.canLogin,
      permissions: memberships.permissions,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.orgId, orgId))
    .orderBy(asc(memberships.kind), asc(users.fullName));
  return rows.map((r) => ({ ...r, kind: r.kind as TeamMember["kind"] }));
}

async function memberOf(orgId: string, userId: string): Promise<TeamMember> {
  const m = (await teamMembers(orgId)).find((x) => x.userId === userId);
  if (!m) throw new NotFoundError("Membre introuvable");
  return m;
}

/** Un technicien (terrain) : réalise des interventions, ou n'a pas d'accès (ouvrier). */
export function isFieldMember(m: Pick<TeamMember, "role" | "permissions" | "canLogin">): boolean {
  return m.role !== "proprietaire" && (!m.canLogin || m.permissions.includes("interventions.realiser"));
}

// ─── Pièces suivies ───────────────────────────────────────────────────────

export type DocOwner = { scope: "entreprise" } | { scope: "membre"; userId: string } | { scope: "materiel"; assetId: string };

function ownerWhere(owner: DocOwner) {
  if (owner.scope === "entreprise") return eq(complianceDocuments.scope, "entreprise");
  if (owner.scope === "membre") return and(eq(complianceDocuments.scope, "membre"), eq(complianceDocuments.userId, owner.userId));
  return and(eq(complianceDocuments.scope, "materiel"), eq(complianceDocuments.assetId, owner.assetId));
}

/** Droit d'agir sur les pièces : RH pour l'entreprise et l'équipe, matériel pour le matériel, chacun pour les siennes. */
function assertDocAccess(ctx: Ctx, owner: DocOwner, write: boolean) {
  if (owner.scope === "materiel") return assertCan(ctx, "materiel.gerer");
  if (owner.scope === "membre" && owner.userId === ctx.userId) return;
  if (owner.scope === "entreprise" && !write && can(ctx, "reglages.gerer")) return;
  assertCan(ctx, "rh.gerer");
}

const docColumns = {
  id: complianceDocuments.id,
  scope: complianceDocuments.scope,
  userId: complianceDocuments.userId,
  assetId: complianceDocuments.assetId,
  type: complianceDocuments.type,
  label: complianceDocuments.label,
  number: complianceDocuments.number,
  issuer: complianceDocuments.issuer,
  category: complianceDocuments.category,
  issuedOn: complianceDocuments.issuedOn,
  expiresOn: complianceDocuments.expiresOn,
  checkedOn: complianceDocuments.checkedOn,
  notApplicable: complianceDocuments.notApplicable,
  notes: complianceDocuments.notes,
  createdAt: complianceDocuments.createdAt,
  createdBy: complianceDocuments.createdBy,
  fileName: complianceDocumentFiles.fileName,
  fileSha256: complianceDocumentFiles.sha256,
  fileUploadedAt: complianceDocumentFiles.uploadedAt,
};

export type DocRow = {
  id: string;
  scope: string;
  userId: string | null;
  assetId: string | null;
  type: string;
  label: string | null;
  number: string | null;
  issuer: string | null;
  category: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  checkedOn: string | null;
  notApplicable: boolean;
  notes: string | null;
  createdAt: Date;
  createdBy: string | null;
  fileName: string | null;
  fileSha256: string | null;
  fileUploadedAt: Date | null;
  hasFile: boolean;
};

async function docsWhere(tx: Tx, where: ReturnType<typeof and>): Promise<DocRow[]> {
  const rows = await tx
    .select(docColumns)
    .from(complianceDocuments)
    .leftJoin(complianceDocumentFiles, eq(complianceDocumentFiles.documentId, complianceDocuments.id))
    .where(and(isNull(complianceDocuments.deletedAt), where))
    .orderBy(desc(complianceDocuments.issuedOn), desc(complianceDocuments.createdAt));
  return rows.map((r) => ({ ...r, hasFile: !!r.fileName }));
}

export async function listDocs(ctx: Ctx, owner: DocOwner): Promise<DocRow[]> {
  assertDocAccess(ctx, owner, false);
  return withTenant(ctx.orgId, (tx) => docsWhere(tx, ownerWhere(owner)));
}

/** Pièces attendues d'une personne (selon son statut et sa fiche RH). */
export async function expectedForMember(ctx: Ctx, m: TeamMember): Promise<string[]> {
  if (m.kind === "sous_traitant") return expectedDocs({ scope: "sous_traitant" });
  const [p] = await withTenant(ctx.orgId, (tx) =>
    tx
      .select({ drives: employeeProfiles.drivesCompanyVehicle, permit: employeeProfiles.needsWorkPermit, contract: employeeProfiles.contractType })
      .from(employeeProfiles)
      .where(eq(employeeProfiles.userId, m.userId)),
  );
  return expectedDocs({
    scope: "salarie",
    field: isFieldMember(m),
    drives: !!p?.drives,
    needsWorkPermit: !!p?.permit,
    employee: m.role !== "proprietaire" && p?.contract !== "dirigeant",
  });
}

export async function memberDocChecklist(ctx: Ctx, userId: string) {
  const owner: DocOwner = { scope: "membre", userId };
  assertDocAccess(ctx, owner, false);
  const [m, docs, tz] = await Promise.all([memberOf(ctx.orgId, userId), listDocs(ctx, owner), orgTimezone(ctx.orgId)]);
  const expected = await expectedForMember(ctx, m);
  return { member: m, rows: docChecklist(expected, docs, localDate(tz)), scope: (m.kind === "sous_traitant" ? "sous_traitant" : "salarie") as "sous_traitant" | "salarie" };
}

async function orgTimezone(orgId: string): Promise<string> {
  return withTenant(orgId, async (tx) => {
    const [o] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, orgId));
    return o?.tz ?? "Europe/Paris";
  });
}

function ownerFromInput(input: ComplianceDocInput): DocOwner {
  if (input.scope === "membre") return { scope: "membre", userId: input.userId! };
  if (input.scope === "materiel") return { scope: "materiel", assetId: input.assetId! };
  return { scope: "entreprise" };
}

/**
 * Enregistre une pièce (nouvelle, ou correction d'une existante). Le fichier est gardé tel que
 * reçu avec son empreinte. Une pièce « vérifiée sur l'original » se passe de fichier.
 */
export async function saveDoc(ctx: Ctx, input: ComplianceDocInput, file?: { name: string; mime: string; data: Buffer } | null): Promise<{ id: string }> {
  const owner = ownerFromInput(input);
  assertDocAccess(ctx, owner, true);
  if (file && file.data.length > MAX_DOC_FILE) throw new HrError("Fichier trop lourd (6 Mo maximum).", "file");
  if (file && !DOC_MIMES.includes(file.mime)) throw new HrError("Format accepté : PDF ou photo (JPEG, PNG).", "file");
  const t = docType(input.type);
  if (!t.scopes.length) throw new HrError("Type de document inconnu.");
  if (owner.scope === "membre") await memberOf(ctx.orgId, owner.userId);
  const id = await withTenant(ctx.orgId, async (tx) => {
    if (owner.scope === "materiel") {
      const [a] = await tx.select({ id: assets.id }).from(assets).where(and(eq(assets.id, owner.assetId), isNull(assets.deletedAt)));
      if (!a) throw new NotFoundError("Matériel introuvable");
    }
    const values = {
      type: input.type,
      label: input.type === "autre" ? input.label : null,
      number: input.number,
      issuer: input.issuer,
      category: input.category,
      issuedOn: input.issuedOn,
      expiresOn: input.expiresOn ?? defaultExpiry(input.type, input.issuedOn),
      checkedOn: input.checkedOn,
      notes: input.notes,
      notApplicable: false,
    };
    let docId = input.id;
    if (docId) {
      const [cur] = await tx.select({ id: complianceDocuments.id }).from(complianceDocuments).where(and(eq(complianceDocuments.id, docId), ownerWhere(owner), isNull(complianceDocuments.deletedAt)));
      if (!cur) throw new NotFoundError("Document introuvable");
      await tx.update(complianceDocuments).set(values).where(eq(complianceDocuments.id, docId));
    } else {
      // « Non concerné » remplacé par une vraie pièce
      await tx
        .update(complianceDocuments)
        .set({ deletedAt: new Date() })
        .where(and(ownerWhere(owner), eq(complianceDocuments.type, input.type), eq(complianceDocuments.notApplicable, true), isNull(complianceDocuments.deletedAt)));
      docId = (
        await tx
          .insert(complianceDocuments)
          .values({
            orgId: ctx.orgId,
            scope: owner.scope,
            userId: owner.scope === "membre" ? owner.userId : null,
            assetId: owner.scope === "materiel" ? owner.assetId : null,
            createdBy: ctx.userId,
            ...values,
          })
          .returning({ id: complianceDocuments.id })
      )[0].id;
    }
    if (file) {
      const proof = { fileName: file.name.slice(0, 150), mime: file.mime, data: file.data, sha256: createHash("sha256").update(file.data).digest("hex"), uploadedAt: new Date(), uploadedBy: ctx.userId };
      await tx
        .insert(complianceDocumentFiles)
        .values({ documentId: docId, orgId: ctx.orgId, ...proof })
        .onConflictDoUpdate({ target: complianceDocumentFiles.documentId, set: proof });
    }
    // Attestation de capacité de l'entreprise : son numéro est celui imprimé sur les fiches fluides.
    if (owner.scope === "entreprise" && input.type === "adc" && input.number) {
      await tx.update(organizations).set({ fluidCapacityCertificate: input.number }).where(eq(organizations.id, ctx.orgId));
    }
    return docId;
  });
  return { id };
}

/** Marque une pièce attendue comme « non concernée » (ou annule ce choix). */
export async function setDocNotApplicable(ctx: Ctx, owner: DocOwner, type: string, notApplicable: boolean): Promise<void> {
  assertDocAccess(ctx, owner, true);
  if (owner.scope === "membre" && owner.userId === ctx.userId && !can(ctx, "rh.gerer")) throw new ForbiddenError("rh.gerer");
  await withTenant(ctx.orgId, async (tx) => {
    await tx
      .update(complianceDocuments)
      .set({ deletedAt: new Date() })
      .where(and(ownerWhere(owner), eq(complianceDocuments.type, type), eq(complianceDocuments.notApplicable, true), isNull(complianceDocuments.deletedAt)));
    if (notApplicable) {
      await tx.insert(complianceDocuments).values({
        orgId: ctx.orgId,
        scope: owner.scope,
        userId: owner.scope === "membre" ? owner.userId : null,
        assetId: owner.scope === "materiel" ? owner.assetId : null,
        type,
        notApplicable: true,
        createdBy: ctx.userId,
      });
    }
  });
}

/** Supprime une pièce (et son fichier). Réservé au bureau. */
export async function deleteDoc(ctx: Ctx, id: string): Promise<DocOwner> {
  return withTenant(ctx.orgId, async (tx) => {
    const [d] = await tx.select().from(complianceDocuments).where(and(eq(complianceDocuments.id, id), isNull(complianceDocuments.deletedAt)));
    if (!d) throw new NotFoundError("Document introuvable");
    const owner: DocOwner = d.scope === "membre" ? { scope: "membre", userId: d.userId! } : d.scope === "materiel" ? { scope: "materiel", assetId: d.assetId! } : { scope: "entreprise" };
    if (owner.scope === "materiel") assertCan(ctx, "materiel.gerer");
    else assertCan(ctx, "rh.gerer");
    await tx.update(complianceDocuments).set({ deletedAt: new Date() }).where(eq(complianceDocuments.id, id));
    await tx.delete(complianceDocumentFiles).where(eq(complianceDocumentFiles.documentId, id));
    return owner;
  });
}

export async function docFile(ctx: Ctx, id: string) {
  return withTenant(ctx.orgId, async (tx) => {
    const [d] = await tx.select().from(complianceDocuments).where(and(eq(complianceDocuments.id, id), isNull(complianceDocuments.deletedAt)));
    if (!d) return null;
    const owner: DocOwner = d.scope === "membre" ? { scope: "membre", userId: d.userId! } : d.scope === "materiel" ? { scope: "materiel", assetId: d.assetId! } : { scope: "entreprise" };
    assertDocAccess(ctx, owner, false);
    const [f] = await tx.select().from(complianceDocumentFiles).where(eq(complianceDocumentFiles.documentId, id));
    return f ?? null;
  });
}

export type ComplianceAlert = {
  ownerLabel: string;
  ownerKind: "entreprise" | "salarie" | "sous_traitant" | "materiel";
  href: string;
  type: string;
  label: string;
  status: DocStatus;
  expiresOn: string | null;
};

/**
 * Toutes les pièces à traiter : manquantes, expirées ou à renouveler dans le mois, pour
 * l'entreprise, chaque membre actif et chaque matériel en service.
 */
export async function complianceAlerts(ctx: Ctx): Promise<ComplianceAlert[]> {
  const rh = can(ctx, "rh.gerer");
  const mat = can(ctx, "materiel.gerer");
  if (!rh && !mat) return [];
  const members = rh ? (await teamMembers(ctx.orgId)).filter((m) => m.active) : [];
  const data = await withTenant(ctx.orgId, async (tx) => {
    const [o] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    const docs = await docsWhere(tx, undefined);
    const profiles = rh ? await tx.select().from(employeeProfiles) : [];
    const assetRows = mat ? await tx.select({ id: assets.id, name: assets.name, kind: assets.kind }).from(assets).where(and(isNull(assets.deletedAt), ne(assets.status, "sorti"))) : [];
    return { tz: o?.tz ?? "Europe/Paris", docs, profiles, assetRows };
  });
  const today = localDate(data.tz);
  const out: ComplianceAlert[] = [];
  const push = (ownerLabel: string, ownerKind: ComplianceAlert["ownerKind"], href: string, expected: string[], docs: DocRow[]) => {
    for (const r of docChecklist(expected, docs, today)) {
      if (r.status === "ok" || r.status === "non_concerne") continue;
      out.push({ ownerLabel, ownerKind, href, type: r.type, label: r.doc?.label ?? r.label, status: r.status, expiresOn: r.doc?.expiresOn ?? null });
    }
  };
  if (rh) {
    push("Entreprise", "entreprise", "/documents", expectedDocs({ scope: "entreprise" }), data.docs.filter((d) => d.scope === "entreprise"));
    for (const m of members) {
      const p = data.profiles.find((x) => x.userId === m.userId);
      if (p?.leftOn && p.leftOn < today) continue;
      const expected =
        m.kind === "sous_traitant"
          ? expectedDocs({ scope: "sous_traitant" })
          : expectedDocs({ scope: "salarie", field: isFieldMember(m), drives: !!p?.drivesCompanyVehicle, needsWorkPermit: !!p?.needsWorkPermit, employee: m.role !== "proprietaire" && p?.contractType !== "dirigeant" });
      push(m.fullName, m.kind, `/equipe/${m.userId}?onglet=documents`, expected, data.docs.filter((d) => d.userId === m.userId));
    }
  }
  for (const a of data.assetRows) push(a.name, "materiel", `/materiel/${a.id}?onglet=documents`, expectedDocs({ scope: "materiel", kind: a.kind }), data.docs.filter((d) => d.assetId === a.id));
  const rank: Record<DocStatus, number> = { expire: 0, manquant: 1, bientot: 2, ok: 3, non_concerne: 4 };
  return out.sort((a, b) => rank[a.status] - rank[b.status] || (a.expiresOn ?? "").localeCompare(b.expiresOn ?? ""));
}

/** Pièce valide à une date (pour les contrôles du planning). */
export async function validDocsOn(ctx: Ctx, userIds: string[], types: string[], on: string): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>(userIds.map((u) => [u, new Set<string>()]));
  if (!userIds.length) return out;
  const rows = await withTenant(ctx.orgId, (tx) =>
    tx
      .select({ userId: complianceDocuments.userId, type: complianceDocuments.type, expiresOn: complianceDocuments.expiresOn, issuedOn: complianceDocuments.issuedOn, checkedOn: complianceDocuments.checkedOn, notApplicable: complianceDocuments.notApplicable })
      .from(complianceDocuments)
      .where(and(isNull(complianceDocuments.deletedAt), eq(complianceDocuments.scope, "membre"), inArray(complianceDocuments.userId, userIds), inArray(complianceDocuments.type, types))),
  );
  for (const r of rows) {
    if (r.notApplicable) continue;
    if (docStatus(r, on) === "expire") continue;
    out.get(r.userId!)?.add(r.type);
  }
  return out;
}

// ─── Fiche salarié ─────────────────────────────────────────────────────────

export type EmployeeProfile = typeof employeeProfiles.$inferSelect;

export async function getEmployeeProfile(ctx: Ctx, userId: string): Promise<EmployeeProfile | null> {
  if (userId !== ctx.userId) assertCan(ctx, "rh.gerer");
  const [p] = await withTenant(ctx.orgId, (tx) => tx.select().from(employeeProfiles).where(eq(employeeProfiles.userId, userId)));
  return p ?? null;
}

export async function saveEmployeeProfile(ctx: Ctx, userId: string, input: EmployeeProfileInput): Promise<void> {
  assertCan(ctx, "rh.gerer");
  const m = await memberOf(ctx.orgId, userId);
  if (m.kind !== "salarie") throw new HrError("Ce membre n'est pas salarié.");
  const db = await getDb();
  await db.update(users).set({ fullName: input.fullName, phone: input.phone }).where(eq(users.id, userId));
  if (input.position) await db.update(memberships).set({ title: input.position }).where(and(eq(memberships.orgId, ctx.orgId), eq(memberships.userId, userId)));
  const values = {
    contractType: input.contractType,
    hiredOn: input.hiredOn,
    leftOn: input.leftOn,
    position: input.position,
    qualification: input.qualification,
    birthDate: input.birthDate,
    nationality: input.nationality,
    sex: input.sex,
    weeklyMinutes: input.weeklyHours,
    annualLeaveX10: input.annualLeave,
    drivesCompanyVehicle: input.drivesCompanyVehicle,
    needsWorkPermit: input.needsWorkPermit,
    emergencyName: input.emergencyName,
    emergencyPhone: input.emergencyPhone,
    notes: input.notes,
  };
  await withTenant(ctx.orgId, (tx) =>
    tx
      .insert(employeeProfiles)
      .values({ orgId: ctx.orgId, userId, ...values })
      .onConflictDoUpdate({ target: [employeeProfiles.orgId, employeeProfiles.userId], set: values }),
  );
}

/** Crée la fiche RH d'un salarié ajouté par le bureau (date d'entrée, contrat, poste). */
export async function initEmployeeProfile(orgId: string, userId: string, v: { contractType: string | null; hiredOn: string | null; position: string | null }): Promise<void> {
  await withTenant(orgId, (tx) =>
    tx
      .insert(employeeProfiles)
      .values({ orgId, userId, contractType: v.contractType, hiredOn: v.hiredOn, position: v.position, weeklyMinutes: 35 * 60 })
      .onConflictDoNothing(),
  );
}

// ─── Coût horaire (historique) ────────────────────────────────────────────

function assertCostAccess(ctx: Ctx) {
  if (!can(ctx, "rh.gerer") && !can(ctx, "chantiers.rentabilite")) throw new ForbiddenError("rh.gerer");
}

export async function memberRateHistory(ctx: Ctx, userId: string) {
  assertCostAccess(ctx);
  return withTenant(ctx.orgId, (tx) =>
    tx
      .select()
      .from(memberRates)
      .where(and(eq(memberRates.userId, userId), isNull(memberRates.deletedAt)))
      .orderBy(desc(memberRates.effectiveFrom), desc(memberRates.createdAt)),
  );
}

/** Recopie dans `member_costs` le coût en vigueur aujourd'hui (utilisé partout ailleurs). */
async function syncCurrentCost(tx: Tx, orgId: string, userId: string, today: string) {
  const [cur] = await tx
    .select({ cents: memberRates.hourlyCostCents })
    .from(memberRates)
    .where(and(eq(memberRates.userId, userId), isNull(memberRates.deletedAt), lte(memberRates.effectiveFrom, today)))
    .orderBy(desc(memberRates.effectiveFrom), desc(memberRates.createdAt))
    .limit(1);
  if (!cur) {
    await tx.delete(memberCosts).where(eq(memberCosts.userId, userId));
    return;
  }
  await tx
    .insert(memberCosts)
    .values({ orgId, userId, hourlyCostCents: cur.cents })
    .onConflictDoUpdate({ target: [memberCosts.orgId, memberCosts.userId], set: { hourlyCostCents: cur.cents, deletedAt: null } });
}

export async function addMemberRate(ctx: Ctx, userId: string, input: MemberRateInput): Promise<{ hourlyCostCents: number }> {
  assertCostAccess(ctx);
  await memberOf(ctx.orgId, userId);
  const hourly = input.hourlyCost ?? loadedHourlyCents(input.gross!, input.chargesRate, input.leaveFundRate);
  await withTenant(ctx.orgId, async (tx) => {
    const [o] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    // Même date d'effet : la nouvelle saisie remplace l'ancienne (correction).
    await tx
      .update(memberRates)
      .set({ deletedAt: new Date() })
      .where(and(eq(memberRates.userId, userId), eq(memberRates.effectiveFrom, input.effectiveFrom), isNull(memberRates.deletedAt)));
    await tx.insert(memberRates).values({
      orgId: ctx.orgId,
      userId,
      effectiveFrom: input.effectiveFrom,
      grossHourlyCents: input.gross,
      chargesRateBp: input.chargesRate,
      leaveFundRateBp: input.leaveFundRate,
      hourlyCostCents: hourly,
      createdBy: ctx.userId,
    });
    await syncCurrentCost(tx, ctx.orgId, userId, localDate(o?.tz ?? "Europe/Paris"));
  });
  return { hourlyCostCents: hourly };
}

export async function deleteMemberRate(ctx: Ctx, id: string): Promise<{ userId: string }> {
  assertCostAccess(ctx);
  return withTenant(ctx.orgId, async (tx) => {
    const [r] = await tx.update(memberRates).set({ deletedAt: new Date() }).where(and(eq(memberRates.id, id), isNull(memberRates.deletedAt))).returning({ userId: memberRates.userId });
    if (!r) throw new NotFoundError("Coût introuvable");
    const [o] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    await syncCurrentCost(tx, ctx.orgId, r.userId, localDate(o?.tz ?? "Europe/Paris"));
    return r;
  });
}

/** Coût saisi depuis l'écran des coûts horaires des chantiers : entre dans l'historique à la date du jour. */
export async function recordRateChange(tx: Tx, orgId: string, userId: string, cents: number | null, today: string, by: string): Promise<void> {
  const [cur] = await tx
    .select({ cents: memberRates.hourlyCostCents })
    .from(memberRates)
    .where(and(eq(memberRates.userId, userId), isNull(memberRates.deletedAt), lte(memberRates.effectiveFrom, today)))
    .orderBy(desc(memberRates.effectiveFrom), desc(memberRates.createdAt))
    .limit(1);
  if (cents == null) {
    await tx.update(memberRates).set({ deletedAt: new Date() }).where(and(eq(memberRates.userId, userId), isNull(memberRates.deletedAt)));
    return;
  }
  if (cur?.cents === cents) return;
  await tx.update(memberRates).set({ deletedAt: new Date() }).where(and(eq(memberRates.userId, userId), eq(memberRates.effectiveFrom, today), isNull(memberRates.deletedAt)));
  await tx.insert(memberRates).values({ orgId, userId, effectiveFrom: today, hourlyCostCents: cents, createdBy: by });
}

// ─── Congés et absences ───────────────────────────────────────────────────

export type LeaveRow = typeof leaveRequests.$inferSelect & { userName?: string };

export async function listLeaves(ctx: Ctx, opts: { userId?: string; from?: string; to?: string; status?: string[] } = {}): Promise<LeaveRow[]> {
  if (opts.userId !== ctx.userId && !can(ctx, "rh.gerer") && !can(ctx, "planning.tous")) throw new ForbiddenError("rh.gerer");
  const rows = await withTenant(ctx.orgId, (tx) =>
    tx
      .select()
      .from(leaveRequests)
      .where(
        and(
          isNull(leaveRequests.deletedAt),
          opts.userId ? eq(leaveRequests.userId, opts.userId) : undefined,
          opts.from ? gte(leaveRequests.endOn, opts.from) : undefined,
          opts.to ? lte(leaveRequests.startOn, opts.to) : undefined,
          opts.status ? inArray(leaveRequests.status, opts.status) : undefined,
        ),
      )
      .orderBy(desc(leaveRequests.startOn)),
  );
  if (opts.userId) return rows;
  const names = new Map((await teamMembers(ctx.orgId)).map((m) => [m.userId, m.fullName]));
  return rows.map((r) => ({ ...r, userName: names.get(r.userId) ?? "?" }));
}

/**
 * Demande de congé. Le salarié demande pour lui (à valider) ; le bureau peut saisir directement
 * une absence acceptée pour un membre.
 */
export async function createLeave(ctx: Ctx, input: LeaveInput): Promise<{ id: string; status: string }> {
  const userId = input.userId ?? ctx.userId;
  const office = can(ctx, "rh.gerer");
  if (userId !== ctx.userId && !office) throw new ForbiddenError("rh.gerer");
  const m = await memberOf(ctx.orgId, userId);
  if (m.kind === "sous_traitant") throw new HrError("Les congés ne concernent que les salariés.");
  const row = await withTenant(ctx.orgId, async (tx) => {
    const [o] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    const days = leaveDaysX10(input.startOn, input.endOn, { startHalf: input.startHalf, endHalf: input.endHalf, timeZone: o?.tz });
    if (days === 0 && input.kind === "conges_payes") throw new HrError("Aucun jour ouvrable dans cette période (dimanche ou jour férié).", "endOn");
    const [overlap] = await tx
      .select({ id: leaveRequests.id })
      .from(leaveRequests)
      .where(
        and(
          eq(leaveRequests.userId, userId),
          isNull(leaveRequests.deletedAt),
          inArray(leaveRequests.status, ["demande", "acceptee"]),
          lte(leaveRequests.startOn, input.endOn),
          gte(leaveRequests.endOn, input.startOn),
        ),
      );
    if (overlap) throw new HrError("Une absence est déjà demandée ou prévue sur ces dates.", "startOn");
    const direct = office && userId !== ctx.userId;
    const [row] = await tx
      .insert(leaveRequests)
      .values({
        orgId: ctx.orgId,
        userId,
        kind: input.kind,
        startOn: input.startOn,
        endOn: input.endOn,
        startHalf: input.startHalf,
        endHalf: input.endHalf,
        daysX10: days,
        status: direct ? "acceptee" : "demande",
        comment: input.comment,
        requestedBy: ctx.userId,
        ...(direct ? { decidedBy: ctx.userId, decidedAt: new Date() } : {}),
      })
      .returning({ id: leaveRequests.id, status: leaveRequests.status });
    return row;
  });
  if (row.status === "demande") {
    await safely(async () => {
      const name = (await memberNames(ctx.orgId, [userId])).get(userId) ?? "Un membre";
      await notifyOrg(ctx.orgId, {
        type: "conge_demande",
        exclude: ctx.userId,
        title: `Demande de congé : ${name}`,
        body: `${LEAVE_KINDS[input.kind as LeaveKind] ?? "Absence"} du ${formatIsoDate(input.startOn, "medium")} au ${formatIsoDate(input.endOn, "medium")}.`,
        url: `/equipe/${userId}?onglet=conges`,
        dedupeKey: `conge:${row.id}`,
      });
    });
  }
  return row;
}

export async function decideLeave(ctx: Ctx, id: string, accept: boolean, note?: string | null): Promise<{ userId: string }> {
  assertCan(ctx, "rh.gerer");
  const r = await withTenant(ctx.orgId, async (tx) => {
    const [l] = await tx.select().from(leaveRequests).where(and(eq(leaveRequests.id, id), isNull(leaveRequests.deletedAt))).for("update");
    if (!l) throw new NotFoundError("Demande introuvable");
    if (l.status !== "demande" && !(l.status === "acceptee" && !accept)) throw new HrError("Cette demande a déjà été traitée.");
    await tx
      .update(leaveRequests)
      .set({ status: accept ? "acceptee" : "refusee", decisionNote: note?.trim().slice(0, 300) || null, decidedBy: ctx.userId, decidedAt: new Date() })
      .where(eq(leaveRequests.id, id));
    return { userId: l.userId, startOn: l.startOn, endOn: l.endOn, was: l.status };
  });
  await safely(() =>
    notify({
      type: "conge_decision",
      orgId: ctx.orgId,
      to: [r.userId],
      exclude: ctx.userId,
      title: accept ? "Congé accepté" : r.was === "acceptee" ? "Congé annulé par l'entreprise" : "Congé refusé",
      body: `Du ${formatIsoDate(r.startOn, "medium")} au ${formatIsoDate(r.endOn, "medium")}${note?.trim() ? ` · ${note.trim().slice(0, 200)}` : ""}.`,
      url: "/mon-espace",
      dedupeKey: `conge_decision:${id}:${accept ? "oui" : "non"}`,
    }),
  );
  return { userId: r.userId };
}

/** Annulation par le salarié (demande en attente ou congé pas encore commencé) ou par le bureau. */
export async function cancelLeave(ctx: Ctx, id: string): Promise<{ userId: string }> {
  return withTenant(ctx.orgId, async (tx) => {
    const [l] = await tx.select().from(leaveRequests).where(and(eq(leaveRequests.id, id), isNull(leaveRequests.deletedAt))).for("update");
    if (!l) throw new NotFoundError("Demande introuvable");
    const office = can(ctx, "rh.gerer");
    if (l.userId !== ctx.userId && !office) throw new ForbiddenError("rh.gerer");
    const [o] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    const today = localDate(o?.tz ?? "Europe/Paris");
    if (!office && !(l.status === "demande" || (l.status === "acceptee" && l.startOn > today))) {
      throw new HrError("Ce congé a commencé : demandez au bureau de le modifier.");
    }
    if (l.status === "annulee" || l.status === "refusee") return { userId: l.userId };
    await tx.update(leaveRequests).set({ status: "annulee", decidedBy: ctx.userId, decidedAt: new Date() }).where(eq(leaveRequests.id, id));
    return { userId: l.userId };
  });
}

/** Solde indicatif de congés payés sur l'année de congés en cours (1er mai – 30 avril). */
export function leaveBalance(annualX10: number, leaves: LeaveRow[], today: string, timeZone?: string) {
  const { from, to } = leaveYear(today);
  const cp = leaves.filter((l) => l.kind === "conges_payes");
  const sum = (status: string) => cp.filter((l) => l.status === status).reduce((s, l) => s + leaveDaysInPeriod(l, from, to, timeZone), 0);
  const takenX10 = sum("acceptee");
  const pendingX10 = sum("demande");
  return { from, to, annualX10, takenX10, pendingX10, leftX10: annualX10 - takenX10 };
}

/** Absences acceptées ou demandées qui touchent une période (planning, contrôle d'affectation). */
export async function absencesBetween(ctx: Ctx, from: string, to: string): Promise<LeaveRow[]> {
  return withTenant(ctx.orgId, (tx) =>
    tx
      .select()
      .from(leaveRequests)
      .where(and(isNull(leaveRequests.deletedAt), inArray(leaveRequests.status, ["demande", "acceptee"]), lte(leaveRequests.startOn, to), gte(leaveRequests.endOn, from))),
  );
}

export async function pendingLeaveCount(ctx: Ctx): Promise<number> {
  if (!can(ctx, "rh.gerer")) return 0;
  const rows = await withTenant(ctx.orgId, (tx) =>
    tx.select({ id: leaveRequests.id }).from(leaveRequests).where(and(isNull(leaveRequests.deletedAt), eq(leaveRequests.status, "demande"))),
  );
  return rows.length;
}

// ─── Registre unique du personnel ─────────────────────────────────────────

export async function personnelRegister(ctx: Ctx) {
  assertCan(ctx, "rh.gerer");
  const members = (await teamMembers(ctx.orgId)).filter((m) => m.kind === "salarie");
  const data = await withTenant(ctx.orgId, async (tx) => {
    const profiles = await tx.select().from(employeeProfiles);
    const permits = await tx
      .select({ userId: complianceDocuments.userId, number: complianceDocuments.number, label: complianceDocuments.label, issuedOn: complianceDocuments.issuedOn, createdAt: complianceDocuments.createdAt })
      .from(complianceDocuments)
      .where(and(isNull(complianceDocuments.deletedAt), eq(complianceDocuments.type, "titre_sejour"), eq(complianceDocuments.notApplicable, false)))
      .orderBy(desc(complianceDocuments.issuedOn));
    const [org] = await tx.select({ name: organizations.name, siret: organizations.siret, tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    return { profiles, permits, org };
  });
  const rows = members
    .map((m) => {
      const p = data.profiles.find((x) => x.userId === m.userId);
      const permit = data.permits.find((x) => x.userId === m.userId);
      return { name: m.fullName, profile: p ?? null, permit: permit ?? null, role: m.role };
    })
    .filter((r) => r.profile?.contractType !== "dirigeant" && r.role !== "proprietaire")
    .sort((a, b) => (a.profile?.hiredOn ?? "9999").localeCompare(b.profile?.hiredOn ?? "9999") || a.name.localeCompare(b.name));
  return { org: data.org, rows, today: localDate(data.org?.tz ?? "Europe/Paris") };
}

/** Absences du jour (liste de l'équipe). */
export async function absentToday(ctx: Ctx): Promise<Map<string, string>> {
  const tz = await orgTimezone(ctx.orgId);
  const today = localDate(tz);
  const rows = await withTenant(ctx.orgId, (tx) =>
    tx
      .select({ userId: leaveRequests.userId, kind: leaveRequests.kind, endOn: leaveRequests.endOn })
      .from(leaveRequests)
      .where(and(isNull(leaveRequests.deletedAt), eq(leaveRequests.status, "acceptee"), lte(leaveRequests.startOn, today), gte(leaveRequests.endOn, today))),
  );
  return new Map(rows.map((r) => [r.userId, r.endOn]));
}


const FLUID_TYPES = new Set(["installation", "mise_en_service", "depannage", "entretien", "controle_etancheite", "demontage"]);

/**
 * Points d'attention sur une intervention planifiée : technicien absent ce jour-là, ou sans
 * attestation valide pour manipuler les fluides (aptitude pour un salarié, capacité pour un
 * sous-traitant). Information seulement : rien n'est bloqué.
 */
export async function assignmentWarnings(ctx: Ctx, opts: { technicianIds: string[]; type: string; on: string | null }): Promise<string[]> {
  if (!opts.technicianIds.length || !opts.on) return [];
  const members = (await teamMembers(ctx.orgId)).filter((m) => opts.technicianIds.includes(m.userId));
  const out: string[] = [];
  const leaves = await withTenant(ctx.orgId, (tx) =>
    tx
      .select({ userId: leaveRequests.userId, status: leaveRequests.status, endOn: leaveRequests.endOn })
      .from(leaveRequests)
      .where(and(isNull(leaveRequests.deletedAt), inArray(leaveRequests.userId, opts.technicianIds), inArray(leaveRequests.status, ["demande", "acceptee"]), lte(leaveRequests.startOn, opts.on!), gte(leaveRequests.endOn, opts.on!))),
  );
  for (const l of leaves) {
    const m = members.find((x) => x.userId === l.userId);
    if (m) out.push(l.status === "acceptee" ? `${m.fullName} est en congé ce jour-là.` : `${m.fullName} a demandé un congé ce jour-là (pas encore validé).`);
  }
  if (FLUID_TYPES.has(opts.type)) {
    const valid = await validDocsOn(ctx, opts.technicianIds, ["aptitude_fluides", "adc"], opts.on);
    for (const m of members) {
      if (m.role === "proprietaire") continue;
      const has = valid.get(m.userId) ?? new Set();
      if (m.kind === "sous_traitant" && !has.has("adc")) out.push(`${m.fullName} : pas d'attestation de capacité valide enregistrée pour manipuler les fluides.`);
      if (m.kind === "salarie" && !has.has("aptitude_fluides")) out.push(`${m.fullName} : pas d'attestation d'aptitude fluides valide enregistrée.`);
    }
  }
  return out;
}
