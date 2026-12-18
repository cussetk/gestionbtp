/**
 * Matériel de l'entreprise et mises à disposition sur les chantiers.
 *
 * Un matériel ne peut pas être à deux endroits : une mise à disposition qui en chevauche une
 * autre est refusée, avec la prochaine date libre. Seule exception : prolonger un chantier en
 * cours en acceptant le conflit (le chantier suivant est alors signalé en rouge).
 */
import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { withTenant, type Tx } from "@/db";
import { assetBookings, assets, clients, documents, organizations, purchaseInvoices, suppliers } from "@/db/schema";
import { addDays, formatIsoDate, localDate } from "@/lib/dates";
import { assetAvailability, bookingConflicts, bookingDays, bookingEnd, nextFreeStart } from "@/lib/hr";
import { assertCan, can, ForbiddenError } from "@/lib/permissions";
import type { AssetInput, BookingInput } from "@/lib/validation";
import { NotFoundError, type Ctx } from "./clients";

export class AssetError extends Error {
  constructor(
    message: string,
    public field?: string,
  ) {
    super(message);
  }
}

/** Mise à disposition refusée : chevauchement, avec la première date à laquelle il est libre. */
export class BookingConflictError extends AssetError {
  constructor(
    message: string,
    public nextFree: string,
    public canExtend: boolean,
  ) {
    super(message, "startOn");
  }
}

export type AssetRow = typeof assets.$inferSelect;

function assertView(ctx: Ctx) {
  if (!can(ctx, "materiel.gerer") && !can(ctx, "planning.tous")) throw new ForbiddenError("materiel.gerer");
}

export type BookingRow = {
  id: string;
  assetId: string;
  documentId: string | null;
  label: string | null;
  startOn: string;
  endOn: string;
  returnedOn: string | null;
  notes: string | null;
  docNumber: string | null;
  docType: string | null;
  clientName: string | null;
  subject: string | null;
  /** Où est le matériel : « Devis D-2026-012, Dupont » ou le libellé libre. */
  where: string;
};

async function bookingsWhere(tx: Tx, where: ReturnType<typeof and>): Promise<BookingRow[]> {
  const rows = await tx
    .select({
      id: assetBookings.id,
      assetId: assetBookings.assetId,
      documentId: assetBookings.documentId,
      label: assetBookings.label,
      startOn: assetBookings.startOn,
      endOn: assetBookings.endOn,
      returnedOn: assetBookings.returnedOn,
      notes: assetBookings.notes,
      docNumber: documents.number,
      docType: documents.type,
      clientName: clients.displayName,
      subject: documents.subject,
    })
    .from(assetBookings)
    .leftJoin(documents, eq(documents.id, assetBookings.documentId))
    .leftJoin(clients, eq(clients.id, documents.clientId))
    .where(and(isNull(assetBookings.deletedAt), where))
    .orderBy(asc(assetBookings.startOn));
  return rows.map((r) => ({ ...r, where: r.label ?? (r.clientName ? `${r.clientName}${r.docNumber ? ` (${r.docNumber})` : ""}` : (r.docNumber ?? "Chantier")) }));
}

async function today(tx: Tx, orgId: string) {
  const [o] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, orgId));
  return localDate(o?.tz ?? "Europe/Paris");
}

export async function listAssets(ctx: Ctx, opts: { includeRetired?: boolean } = {}) {
  assertView(ctx);
  return withTenant(ctx.orgId, async (tx) => {
    const day = await today(tx, ctx.orgId);
    const list = await tx
      .select()
      .from(assets)
      .where(and(isNull(assets.deletedAt), opts.includeRetired ? undefined : ne(assets.status, "sorti")))
      .orderBy(asc(assets.kind), asc(assets.name));
    const ids = list.map((a) => a.id);
    const bookings = ids.length ? await bookingsWhere(tx, and(inArray(assetBookings.assetId, ids), gte(sql`coalesce(${assetBookings.returnedOn}, ${assetBookings.endOn})`, day))) : [];
    const yearAgo = addDays(day, -365);
    const spend = ids.length
      ? await tx
          .select({ assetId: purchaseInvoices.assetId, cents: sql<number>`coalesce(sum(${purchaseInvoices.totalHtCents}), 0)::int` })
          .from(purchaseInvoices)
          .where(and(isNull(purchaseInvoices.deletedAt), inArray(purchaseInvoices.assetId, ids), gte(purchaseInvoices.invoiceDate, yearAgo)))
          .groupBy(purchaseInvoices.assetId)
      : [];
    return {
      today: day,
      assets: list.map((a) => {
        const mine = bookings.filter((b) => b.assetId === a.id);
        return { ...a, availability: assetAvailability(mine, day), spend12Cents: Number(spend.find((s) => s.assetId === a.id)?.cents ?? 0) };
      }),
    };
  });
}

export async function getAsset(ctx: Ctx, id: string): Promise<AssetRow> {
  assertView(ctx);
  const [a] = await withTenant(ctx.orgId, (tx) => tx.select().from(assets).where(and(eq(assets.id, id), isNull(assets.deletedAt))));
  if (!a) throw new NotFoundError("Matériel introuvable");
  return a;
}

export async function saveAsset(ctx: Ctx, input: AssetInput): Promise<{ id: string }> {
  assertCan(ctx, "materiel.gerer");
  const values = {
    name: input.name,
    kind: input.kind,
    identifier: input.identifier,
    brand: input.brand,
    model: input.model,
    acquiredOn: input.acquiredOn,
    purchaseCents: input.purchase,
    dailyCostCents: input.dailyCost,
    status: input.status,
    notes: input.notes,
  };
  return withTenant(ctx.orgId, async (tx) => {
    if (input.id) {
      const [u] = await tx.update(assets).set(values).where(and(eq(assets.id, input.id), isNull(assets.deletedAt))).returning({ id: assets.id });
      if (u) return u;
    }
    const [row] = await tx
      .insert(assets)
      .values({ ...(input.id ? { id: input.id } : {}), orgId: ctx.orgId, createdBy: ctx.userId, ...values })
      .returning({ id: assets.id });
    return row;
  });
}

export async function deleteAsset(ctx: Ctx, id: string): Promise<void> {
  assertCan(ctx, "materiel.gerer");
  await withTenant(ctx.orgId, async (tx) => {
    const [used] = await tx.select({ id: purchaseInvoices.id }).from(purchaseInvoices).where(and(eq(purchaseInvoices.assetId, id), isNull(purchaseInvoices.deletedAt))).limit(1);
    if (used) throw new AssetError("Des dépenses sont affectées à ce matériel : passez-le plutôt en « Sorti du parc » pour garder son historique.");
    await tx.update(assets).set({ deletedAt: new Date() }).where(eq(assets.id, id));
  });
}

export async function listBookings(ctx: Ctx, opts: { assetId?: string; from?: string; to?: string; documentId?: string } = {}): Promise<BookingRow[]> {
  assertView(ctx);
  return withTenant(ctx.orgId, (tx) =>
    bookingsWhere(
      tx,
      and(
        opts.assetId ? eq(assetBookings.assetId, opts.assetId) : undefined,
        opts.documentId ? eq(assetBookings.documentId, opts.documentId) : undefined,
        opts.from ? gte(sql`coalesce(${assetBookings.returnedOn}, ${assetBookings.endOn})`, opts.from) : undefined,
        opts.to ? lte(assetBookings.startOn, opts.to) : undefined,
      ),
    ),
  );
}

/**
 * Met un matériel à disposition d'un chantier. Refusé s'il est déjà ailleurs à ces dates, avec la
 * date à laquelle il sera libre. Prolonger un chantier en cours au-delà du début du suivant est
 * possible en le confirmant : le suivant est alors signalé en conflit.
 */
export async function saveBooking(ctx: Ctx, input: BookingInput): Promise<{ id: string }> {
  assertCan(ctx, "materiel.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [a] = await tx.select({ id: assets.id, name: assets.name, status: assets.status }).from(assets).where(and(eq(assets.id, input.assetId), isNull(assets.deletedAt)));
    if (!a) throw new NotFoundError("Matériel introuvable");
    if (a.status === "sorti") throw new AssetError("Ce matériel est sorti du parc.");
    if (input.documentId) {
      const [d] = await tx.select({ id: documents.id }).from(documents).where(and(eq(documents.id, input.documentId), isNull(documents.deletedAt)));
      if (!d) throw new NotFoundError("Chantier introuvable");
    }
    const others = await bookingsWhere(tx, eq(assetBookings.assetId, input.assetId));
    const current = input.id ? others.find((b) => b.id === input.id) : undefined;
    if (input.id && !current) throw new NotFoundError("Mise à disposition introuvable");
    const wanted = { id: input.id, startOn: input.startOn, endOn: input.endOn };
    const conflicts = bookingConflicts(others, wanted);
    // Prolongation : même début, fin repoussée, et le conflit vient d'un chantier qui commence après.
    const extending = !!current && current.startOn === input.startOn && input.endOn > current.endOn && conflicts.every((c) => c.startOn > current.endOn);
    if (conflicts.length && !(extending && input.acceptConflict)) {
      const c = conflicts[0];
      const days = Math.round((Date.parse(`${input.endOn}T12:00:00Z`) - Date.parse(`${input.startOn}T12:00:00Z`)) / 86_400_000) + 1;
      const free = nextFreeStart(others, input.startOn, days, input.id);
      throw new BookingConflictError(
        `${a.name} est déjà sur ${c.where} du ${formatIsoDate(c.startOn, "medium")} au ${formatIsoDate(bookingEnd(c), "medium")}. ` +
          (extending ? `Prolonger jusqu'au ${formatIsoDate(input.endOn, "medium")} décalerait ce chantier.` : `Il est libre pour ${days} jour${days > 1 ? "s" : ""} à partir du ${formatIsoDate(free, "medium")}.`),
        free,
        extending,
      );
    }
    const values = { assetId: input.assetId, documentId: input.documentId, label: input.documentId ? null : input.label, startOn: input.startOn, endOn: input.endOn, notes: input.notes };
    if (input.id) {
      await tx.update(assetBookings).set(values).where(eq(assetBookings.id, input.id));
      return { id: input.id };
    }
    const [row] = await tx.insert(assetBookings).values({ orgId: ctx.orgId, createdBy: ctx.userId, ...values }).returning({ id: assetBookings.id });
    return row;
  });
}

/** Retour au dépôt : libère le matériel (et arrête le coût imputé au chantier). */
export async function returnBooking(ctx: Ctx, id: string, on: string): Promise<{ assetId: string }> {
  assertCan(ctx, "materiel.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [b] = await tx.select().from(assetBookings).where(and(eq(assetBookings.id, id), isNull(assetBookings.deletedAt)));
    if (!b) throw new NotFoundError("Mise à disposition introuvable");
    if (on < b.startOn) throw new AssetError("Le retour ne peut pas précéder le départ.");
    await tx.update(assetBookings).set({ returnedOn: on }).where(eq(assetBookings.id, id));
    return { assetId: b.assetId };
  });
}

export async function deleteBooking(ctx: Ctx, id: string): Promise<{ assetId: string }> {
  assertCan(ctx, "materiel.gerer");
  return withTenant(ctx.orgId, async (tx) => {
    const [b] = await tx.update(assetBookings).set({ deletedAt: new Date() }).where(and(eq(assetBookings.id, id), isNull(assetBookings.deletedAt))).returning({ assetId: assetBookings.assetId });
    if (!b) throw new NotFoundError("Mise à disposition introuvable");
    return b;
  });
}

/** Chantiers proposés pour une mise à disposition : devis et factures récents non annulés. */
export async function chantierTargets(ctx: Ctx) {
  assertView(ctx);
  return withTenant(ctx.orgId, async (tx) => {
    const rows = await tx
      .select({ id: documents.id, type: documents.type, status: documents.status, number: documents.number, subject: documents.subject, client: clients.displayName })
      .from(documents)
      .innerJoin(clients, eq(clients.id, documents.clientId))
      .where(and(isNull(documents.deletedAt), ne(documents.status, "brouillon"), inArray(documents.type, ["devis", "facture"]), sql`${documents.status} not in ('refuse', 'annule')`))
      .orderBy(desc(documents.createdAt))
      .limit(150);
    return rows.map((r) => ({
      id: r.id,
      label: `${r.client}, ${r.type === "devis" ? "devis" : "facture"} ${r.number}${r.type === "devis" && r.status !== "accepte" ? " (non signé)" : ""}${r.subject ? ` (${r.subject})` : ""}`,
    }));
  });
}

/** Mises à disposition en conflit (même matériel, dates qui se chevauchent), à venir ou en cours. */
export async function bookingConflictList(ctx: Ctx): Promise<{ assetId: string; assetName: string; a: BookingRow; b: BookingRow }[]> {
  if (!can(ctx, "materiel.gerer")) return [];
  return withTenant(ctx.orgId, async (tx) => {
    const day = await today(tx, ctx.orgId);
    const rows = await bookingsWhere(tx, gte(sql`coalesce(${assetBookings.returnedOn}, ${assetBookings.endOn})`, day));
    const names = new Map((await tx.select({ id: assets.id, name: assets.name }).from(assets)).map((a) => [a.id, a.name]));
    const out: { assetId: string; assetName: string; a: BookingRow; b: BookingRow }[] = [];
    for (let i = 0; i < rows.length; i++)
      for (let j = i + 1; j < rows.length; j++) {
        const a = rows[i];
        const b = rows[j];
        if (a.assetId === b.assetId && a.startOn <= bookingEnd(b) && b.startOn <= bookingEnd(a)) out.push({ assetId: a.assetId, assetName: names.get(a.assetId) ?? "?", a, b });
      }
    return out;
  });
}

/** Matériel mis à disposition d'un chantier : coût d'usage imputé (jours × coût par jour). */
export async function equipmentCostsFor(tx: Tx, docIds: string[]) {
  if (!docIds.length) return [];
  const rows = await tx
    .select({
      id: assetBookings.id,
      documentId: assetBookings.documentId,
      startOn: assetBookings.startOn,
      endOn: assetBookings.endOn,
      returnedOn: assetBookings.returnedOn,
      assetName: assets.name,
      dailyCostCents: assets.dailyCostCents,
    })
    .from(assetBookings)
    .innerJoin(assets, eq(assets.id, assetBookings.assetId))
    .where(and(isNull(assetBookings.deletedAt), inArray(assetBookings.documentId, docIds)));
  return rows.map((r) => {
    const days = bookingDays(r);
    return { ...r, days, costCents: r.dailyCostCents == null ? null : r.dailyCostCents * days };
  });
}

/** Dépenses affectées à un matériel. */
export async function assetExpenses(ctx: Ctx, assetId: string) {
  assertView(ctx);
  return withTenant(ctx.orgId, (tx) =>
    tx
      .select({
        id: purchaseInvoices.id,
        invoiceDate: purchaseInvoices.invoiceDate,
        totalHtCents: purchaseInvoices.totalHtCents,
        totalTtcCents: purchaseInvoices.totalTtcCents,
        expenseKind: purchaseInvoices.expenseKind,
        supplierName: suppliers.name,
        notes: purchaseInvoices.notes,
      })
      .from(purchaseInvoices)
      .innerJoin(suppliers, eq(suppliers.id, purchaseInvoices.supplierId))
      .where(and(isNull(purchaseInvoices.deletedAt), eq(purchaseInvoices.assetId, assetId)))
      .orderBy(desc(purchaseInvoices.invoiceDate)),
  );
}

export function isAssetError(err: unknown): err is AssetError {
  return err instanceof AssetError;
}
