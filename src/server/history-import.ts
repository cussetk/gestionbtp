/**
 * Reprise de l'historique d'un ancien logiciel (EBP, Excel…).
 *
 * 1. Le fichier est lu dans le navigateur ; les documents lus deviennent un BROUILLON :
 *    clients rapprochés, doublons repérés, climatiseurs et contrats d'entretien proposés.
 * 2. L'utilisateur relit, décoche ce qu'il ne veut pas, puis valide.
 * 3. Seulement alors clients, documents, parc et contrats sont créés. Un import peut être annulé
 *    tant que rien n'a été fait ici sur ses documents (règlement, facture, intervention).
 *
 * Les documents repris gardent leur numéro d'origine et sont marqués « importés » : ils servent au
 * suivi (chiffre d'affaires, impayés, relances, parc), ne se modifient pas, n'ont pas de PDF
 * ClimTerrain et ne partent pas dans les exports comptables (ils y sont déjà par l'ancien logiciel).
 */
import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { withTenant, type Tx } from "@/db";
import {
  clients,
  contractEquipments,
  documentLines,
  documentPayments,
  documents,
  equipments,
  historyImports,
  interventionEquipments,
  interventions,
  maintenanceContracts,
  sites,
  taxRates,
} from "@/db/schema";
import { assertCan } from "@/lib/permissions";
import { localDate } from "@/lib/dates";
import { addMonths } from "@/lib/fluids";
import { normalizeSearch } from "@/lib/text";
import {
  equipmentKindIn,
  fileClientKey,
  MAX_HISTORY_DOCS,
  MAX_HISTORY_LINES,
  nameKey,
  phoneKey,
  proposeContracts,
  proposeEquipments,
  splitClientName,
  type DraftClient,
  type DraftContract,
  type DraftDoc,
  type HistDoc,
  type HistoryDraft,
  type HistorySummary,
  type SkippedRow,
} from "@/lib/history-import";
import { clientDisplayName, NotFoundError, type Ctx } from "./clients";
import { newQrToken } from "./equipments";
import { loadBundle } from "./settings";

export class HistoryImportError extends Error {}

function assertRights(ctx: Ctx) {
  assertCan(ctx, "reglages.gerer");
  assertCan(ctx, "clients.modifier");
  assertCan(ctx, "factures.emettre");
  assertCan(ctx, "devis.modifier");
}

async function orgToday(tx: Tx, orgId: string): Promise<string> {
  const rows = (await tx.execute(sql`select timezone from organizations where id = ${orgId}`)) as unknown as { rows: { timezone: string }[] };
  return localDate(rows.rows[0]?.timezone ?? "Europe/Paris");
}

const docKey = (type: string, number: string) => `${type}|${number.trim().toUpperCase()}`;

/** Réglages utiles à la lecture du fichier (dates par défaut, taux de TVA par défaut). */
export async function historyDefaults(ctx: Ctx) {
  assertRights(ctx);
  return withTenant(ctx.orgId, async (tx) => {
    const b = await loadBundle(tx, ctx.orgId);
    const rate = b.taxRates.find((r) => r.active && r.isDefault) ?? b.taxRates.find((r) => r.active);
    return {
      today: localDate(b.org.timezone),
      quoteValidityDays: b.settings.quoteValidityDays,
      paymentTermsDays: b.settings.paymentTermsDays,
      defaultRateBp: rate?.rateBp ?? 0,
    };
  });
}

// ─── Brouillon ────────────────────────────────────────────────────────────

type ExistingClient = { id: string; displayName: string; externalRef: string | null; email: string | null; phone: string | null; phone2: string | null };

/** Rapproche un client du fichier d'un client existant : code, puis nom, puis e-mail, puis téléphone. */
export function matchClient(c: Pick<DraftClient, "ref" | "name" | "email" | "phone">, existing: ExistingClient[]): { id: string; name: string; by: DraftClient["matchedBy"] } | null {
  const ref = c.ref ? normalizeSearch(c.ref) : "";
  if (ref) {
    const m = existing.find((e) => e.externalRef && normalizeSearch(e.externalRef) === ref);
    if (m) return { id: m.id, name: m.displayName, by: "code" };
  }
  const nk = nameKey(c.name);
  if (nk) {
    const m = existing.filter((e) => nameKey(e.displayName) === nk);
    if (m.length === 1) return { id: m[0].id, name: m[0].displayName, by: "nom" };
  }
  if (c.email) {
    const m = existing.filter((e) => e.email && e.email.toLowerCase() === c.email!.toLowerCase());
    if (m.length === 1) return { id: m[0].id, name: m[0].displayName, by: "email" };
  }
  const pk = phoneKey(c.phone);
  if (pk) {
    const m = existing.filter((e) => phoneKey(e.phone) === pk || phoneKey(e.phone2) === pk);
    if (m.length === 1) return { id: m[0].id, name: m[0].displayName, by: "telephone" };
  }
  return null;
}

export async function createHistoryDraft(
  ctx: Ctx,
  input: { source: string; fileName: string | null; docs: HistDoc[]; skipped: SkippedRow[] },
): Promise<{ id: string }> {
  assertRights(ctx);
  if (input.docs.length === 0) throw new HistoryImportError("Aucun document n'a pu être lu dans ce fichier. Vérifiez les colonnes choisies.");
  if (input.docs.length > MAX_HISTORY_DOCS) {
    throw new HistoryImportError(`Fichier trop long (${input.docs.length} documents) : ${MAX_HISTORY_DOCS} au maximum par import. Exportez une année à la fois.`);
  }
  if (input.docs.reduce((s, d) => s + d.lines.length, 0) > MAX_HISTORY_LINES) {
    throw new HistoryImportError(`Trop de lignes de détail : ${MAX_HISTORY_LINES} au maximum par import. Exportez une année à la fois.`);
  }
  return withTenant(ctx.orgId, async (tx) => {
    const today = await orgToday(tx, ctx.orgId);
    const existing: ExistingClient[] = await tx
      .select({ id: clients.id, displayName: clients.displayName, externalRef: clients.externalRef, email: clients.email, phone: clients.phone, phone2: clients.phone2 })
      .from(clients)
      .where(isNull(clients.deletedAt));
    const numbers = await tx
      .select({ type: documents.type, number: documents.number })
      .from(documents)
      .where(and(inArray(documents.type, ["devis", "facture", "avoir"]), sql`${documents.number} is not null`));
    const taken = new Set(numbers.map((n) => docKey(n.type, n.number!)));

    // Clients du fichier : informations les plus complètes, du document le plus récent au plus ancien.
    const byKey = new Map<string, DraftClient>();
    const sorted = [...input.docs].sort((a, b) => b.issueDate.localeCompare(a.issueDate));
    for (const d of sorted) {
      const k = fileClientKey(d.client);
      const c = byKey.get(k);
      if (!c) {
        byKey.set(k, {
          key: k,
          ref: d.client.ref,
          name: d.client.name,
          identity: splitClientName(d.client.name),
          email: d.client.email,
          phone: d.client.phone,
          addressLine1: d.client.addressLine1,
          postalCode: d.client.postalCode,
          city: d.client.city,
          matchId: null,
          matchName: null,
          matchedBy: null,
          docCount: 1,
        });
      } else {
        c.docCount++;
        c.email ??= d.client.email;
        c.phone ??= d.client.phone;
        if (!c.addressLine1 && d.client.addressLine1) {
          c.addressLine1 = d.client.addressLine1;
          c.postalCode = d.client.postalCode;
          c.city = d.client.city;
        }
      }
    }
    const draftClients = [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
    for (const c of draftClients) {
      const m = matchClient(c, existing);
      if (m) Object.assign(c, { matchId: m.id, matchName: m.name, matchedBy: m.by });
    }

    const seen = new Set<string>();
    const docs: DraftDoc[] = input.docs.map((d) => {
      const k = docKey(d.type, d.number);
      const duplicate = taken.has(k) || seen.has(k);
      seen.add(k);
      return { ...d, clientKey: fileClientKey(d.client), duplicate };
    });
    const fresh = docs.filter((d) => !d.duplicate);

    const matchedIds = draftClients.map((c) => c.matchId).filter((v): v is string => !!v);
    const activeContracts = matchedIds.length
      ? await tx
          .select({ id: maintenanceContracts.id, clientId: maintenanceContracts.clientId })
          .from(maintenanceContracts)
          .where(and(inArray(maintenanceContracts.clientId, matchedIds), eq(maintenanceContracts.status, "actif"), isNull(maintenanceContracts.deletedAt)))
          .orderBy(asc(maintenanceContracts.createdAt))
      : [];
    const contracts: DraftContract[] = proposeContracts(fresh, today).map((p) => {
      const client = byKey.get(p.clientKey);
      const existingId = client?.matchId ? (activeContracts.find((c) => c.clientId === client.matchId)?.id ?? null) : null;
      return { ...p, existingId };
    });

    const draft: HistoryDraft = {
      source: input.source,
      docs,
      clients: draftClients,
      equipments: proposeEquipments(fresh),
      contracts,
      skipped: input.skipped.slice(0, 500),
    };
    const [created] = await tx
      .insert(historyImports)
      .values({ orgId: ctx.orgId, label: input.source.slice(0, 40), fileName: input.fileName?.slice(0, 200) ?? null, draft, createdBy: ctx.userId })
      .returning({ id: historyImports.id });
    return created;
  });
}

// ─── Relecture ────────────────────────────────────────────────────────────

/** Ce que l'écran de relecture affiche (sans le détail des lignes, pour rester léger). */
export type ReviewDoc = Omit<DraftDoc, "lines" | "client"> & { lineCount: number; clientName: string };

export type HistoryReview = {
  id: string;
  label: string;
  fileName: string | null;
  status: "brouillon" | "applique" | "abandonne";
  createdAt: Date;
  appliedAt: Date | null;
  summary: (HistorySummary & { cancelledAt?: string }) | null;
  docs: ReviewDoc[];
  clients: DraftClient[];
  equipments: HistoryDraft["equipments"];
  contracts: DraftContract[];
  skipped: SkippedRow[];
  canCancel: boolean;
};

export async function getHistoryImport(ctx: Ctx, id: string): Promise<HistoryReview> {
  assertRights(ctx);
  return withTenant(ctx.orgId, async (tx) => {
    const [imp] = await tx
      .select()
      .from(historyImports)
      .where(and(eq(historyImports.id, id), isNull(historyImports.deletedAt)));
    if (!imp) throw new NotFoundError("Import introuvable");
    const draft = imp.draft as HistoryDraft;
    const names = new Map(draft.clients.map((c) => [c.key, c.matchName ?? c.name]));
    return {
      id: imp.id,
      label: imp.label,
      fileName: imp.fileName,
      status: imp.status,
      createdAt: imp.createdAt,
      appliedAt: imp.appliedAt,
      // Sans la liste des éléments créés (utile seulement à l'annulation).
      summary: imp.summary ? publicSummary(imp.summary as StoredSummary) : null,
      docs: draft.docs.map(({ lines, client, ...d }) => ({ ...d, lineCount: lines.length, clientName: names.get(d.clientKey) ?? client.name })),
      clients: draft.clients,
      equipments: draft.equipments,
      contracts: draft.contracts,
      skipped: draft.skipped,
      canCancel: imp.status === "applique" && !(imp.summary as { cancelledAt?: string } | null)?.cancelledAt,
    };
  });
}

export async function listHistoryImports(ctx: Ctx, limit = 20) {
  assertRights(ctx);
  return withTenant(ctx.orgId, (tx) =>
    tx
      .select({
        id: historyImports.id,
        label: historyImports.label,
        fileName: historyImports.fileName,
        status: historyImports.status,
        createdAt: historyImports.createdAt,
        summary: historyImports.summary,
      })
      .from(historyImports)
      .where(isNull(historyImports.deletedAt))
      .orderBy(desc(historyImports.createdAt))
      .limit(limit),
  );
}

export async function abandonHistoryImport(ctx: Ctx, id: string): Promise<void> {
  assertRights(ctx);
  await withTenant(ctx.orgId, async (tx) => {
    const done = await tx
      .update(historyImports)
      .set({ status: "abandonne" })
      .where(and(eq(historyImports.id, id), eq(historyImports.status, "brouillon")))
      .returning({ id: historyImports.id });
    if (!done.length) throw new HistoryImportError("Cet import n'est plus un brouillon.");
  });
}

// ─── Application ──────────────────────────────────────────────────────────

export type HistoryApplyInput = {
  importId: string;
  /** Documents à reprendre (clés du brouillon). */
  docs: string[];
  /** Clients rapprochés pour lesquels l'utilisateur préfère créer une nouvelle fiche. */
  newClients: string[];
  equipments: string[];
  contracts: { key: string; visitEveryMonths: number; nextVisitOn: string }[];
};

type Created = {
  clientIds: string[];
  siteIds: string[];
  documentIds: string[];
  equipmentIds: string[];
  contractIds: string[];
  /** Contrats existants dont les dates de visite ont été avancées (pour annuler). */
  contractUpdates: { id: string; lastVisitOn: string | null; nextVisitOn: string | null }[];
  /** Équipements existants dont la date du dernier entretien a été avancée. */
  serviceUpdates: { id: string; lastServiceOn: string | null }[];
};

type StoredSummary = HistorySummary & { created: Created; cancelledAt?: string };

function publicSummary(s: StoredSummary): HistorySummary & { cancelledAt?: string } {
  const out: HistorySummary & { cancelledAt?: string; created?: Created } = { ...s };
  delete out.created;
  return out;
}

/** Taux du document : rapport TVA / HT, arrondi au taux de l'entreprise le plus proche (à 0,3 point près). */
export function snapRate(htCents: number, taxCents: number, known: number[]): number {
  if (htCents <= 0) return 0;
  const raw = Math.round((taxCents * 10000) / htCents);
  const near = known.reduce<number | null>((best, r) => (best === null || Math.abs(r - raw) < Math.abs(best - raw) ? r : best), null);
  return near !== null && Math.abs(near - raw) <= 30 ? near : raw;
}

async function chunks<T>(items: T[], size: number, fn: (part: T[]) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += size) await fn(items.slice(i, i + size));
}

export async function applyHistoryImport(ctx: Ctx, input: HistoryApplyInput): Promise<HistorySummary> {
  assertRights(ctx);
  return withTenant(ctx.orgId, async (tx) => {
    const [imp] = await tx
      .select()
      .from(historyImports)
      .where(and(eq(historyImports.id, input.importId), isNull(historyImports.deletedAt)))
      .for("update");
    if (!imp) throw new NotFoundError("Import introuvable");
    if (imp.status !== "brouillon") throw new HistoryImportError("Cet import a déjà été validé ou abandonné.");
    const draft = imp.draft as HistoryDraft;
    const label = imp.label;
    const now = new Date();

    const wanted = new Set(input.docs);
    // Le brouillon fait foi : l'écran ne choisit que parmi ses propres documents, jamais les doublons.
    const numbers = await tx
      .select({ type: documents.type, number: documents.number })
      .from(documents)
      .where(and(inArray(documents.type, ["devis", "facture", "avoir"]), sql`${documents.number} is not null`));
    const taken = new Set(numbers.map((n) => docKey(n.type, n.number!)));
    const docs = draft.docs.filter((d) => wanted.has(d.key) && !d.duplicate && !taken.has(docKey(d.type, d.number)));
    const summary: StoredSummary = {
      documents: 0,
      factures: 0,
      devis: 0,
      avoirs: 0,
      clientsCreated: 0,
      clientsMatched: 0,
      equipments: 0,
      contractsCreated: 0,
      contractsUpdated: 0,
      ignored: draft.docs.length - docs.length,
      created: { clientIds: [], siteIds: [], documentIds: [], equipmentIds: [], contractIds: [], contractUpdates: [], serviceUpdates: [] },
    };
    if (docs.length === 0) throw new HistoryImportError("Aucun document à reprendre : cochez au moins un document qui n'est pas déjà présent.");

    // Clients
    const forceNew = new Set(input.newClients);
    const usedKeys = new Set(docs.map((d) => d.clientKey));
    const matchedIds = draft.clients.filter((c) => usedKeys.has(c.key) && c.matchId && !forceNew.has(c.key)).map((c) => c.matchId!);
    const stillThere = new Map(
      matchedIds.length
        ? (
            await tx
              .select({ id: clients.id, externalRef: clients.externalRef })
              .from(clients)
              .where(and(inArray(clients.id, matchedIds), isNull(clients.deletedAt)))
          ).map((c) => [c.id, c])
        : [],
    );
    const firstSites = new Map(
      matchedIds.length
        ? (
            await tx
              .select({ id: sites.id, clientId: sites.clientId })
              .from(sites)
              .where(and(inArray(sites.clientId, matchedIds), isNull(sites.deletedAt)))
              .orderBy(desc(sites.createdAt))
          ).map((s) => [s.clientId, s.id])
        : [],
    );
    const clientOf = new Map<string, { id: string; siteId: string | null }>();
    const newClientRows: (typeof clients.$inferInsert)[] = [];
    const newSiteRows: (typeof sites.$inferInsert)[] = [];
    for (const c of draft.clients) {
      if (!usedKeys.has(c.key)) continue;
      const match = c.matchId && !forceNew.has(c.key) ? stillThere.get(c.matchId) : undefined;
      if (match) {
        clientOf.set(c.key, { id: match.id, siteId: firstSites.get(match.id) ?? null });
        summary.clientsMatched++;
        if (c.ref && !match.externalRef) await tx.update(clients).set({ externalRef: c.ref }).where(eq(clients.id, match.id));
        continue;
      }
      const id = crypto.randomUUID();
      const idn = c.identity;
      const values = {
        type: idn.type,
        companyName: idn.companyName,
        firstName: idn.firstName,
        lastName: idn.lastName,
      };
      newClientRows.push({
        id,
        orgId: ctx.orgId,
        ...values,
        email: c.email,
        phone: c.phone,
        addressLine1: c.addressLine1,
        postalCode: c.postalCode,
        city: c.city,
        externalRef: c.ref,
        notes: `Repris de ${label}${c.ref ? ` (code ${c.ref})` : ""}.`,
        displayName: clientDisplayName(values),
        searchText: normalizeSearch([idn.companyName, idn.firstName, idn.lastName, c.email, c.phone, c.city, c.postalCode, c.ref].filter(Boolean).join(" ")),
        createdBy: ctx.userId,
      });
      let siteId: string | null = null;
      if (c.addressLine1 && c.postalCode && c.city) {
        siteId = crypto.randomUUID();
        newSiteRows.push({
          id: siteId,
          orgId: ctx.orgId,
          clientId: id,
          label: idn.type === "professionnel" ? "Siège" : "Domicile",
          addressLine1: c.addressLine1,
          postalCode: c.postalCode,
          city: c.city,
          searchText: normalizeSearch([c.addressLine1, c.postalCode, c.city].join(" ")),
          createdBy: ctx.userId,
        });
        summary.created.siteIds.push(siteId);
      }
      clientOf.set(c.key, { id, siteId });
      summary.created.clientIds.push(id);
      summary.clientsCreated++;
    }
    await chunks(newClientRows, 500, (part) => tx.insert(clients).values(part));
    await chunks(newSiteRows, 500, (part) => tx.insert(sites).values(part));

    // Documents et lignes
    const rates = await tx.select({ id: taxRates.id, rateBp: taxRates.rateBp }).from(taxRates).where(eq(taxRates.active, true));
    const known = rates.map((r) => r.rateBp);
    const rateId = (bp: number) => rates.find((r) => r.rateBp === bp)?.id ?? null;
    const docIds = new Map<string, string>();
    const docRows: (typeof documents.$inferInsert)[] = [];
    const lineRows: (typeof documentLines.$inferInsert)[] = [];
    for (const d of docs) {
      const id = crypto.randomUUID();
      docIds.set(d.key, id);
      const client = clientOf.get(d.clientKey)!;
      const status =
        d.type !== "devis" ? "finalise" : d.quoteState === "refuse" ? "refuse" : d.quoteState === "accepte" || d.quoteState === "facture" ? "accepte" : "finalise";
      const paid = d.type === "facture" ? Math.min(d.paidCents, d.totalTtcCents) : 0;
      docRows.push({
        id,
        orgId: ctx.orgId,
        type: d.type,
        status,
        number: d.number,
        clientId: client.id,
        subject: d.subject,
        issueDate: d.issueDate,
        validUntil: d.validUntil,
        serviceDate: d.type === "facture" ? d.issueDate : null,
        dueDate: d.dueDate,
        totalHtCents: d.totalHtCents,
        totalTaxCents: d.totalTaxCents,
        totalTtcCents: d.totalTtcCents,
        paidCents: paid,
        importedPaidCents: paid,
        importedInvoiced: d.quoteState === "facture",
        importedAt: now,
        importId: imp.id,
        importSource: label,
        // Chantier déjà terminé dans l'ancien logiciel : pas de sortie de stock à proposer.
        stockIssuedAt: now,
        internalNotes: d.autoClosed ? `Devis sans réponse dans ${label}, classé perdu à la reprise.` : null,
        createdBy: ctx.userId,
      });
      const docRate = snapRate(d.totalHtCents, d.totalTaxCents, known);
      const body = d.lines.length
        ? d.lines
        : [
            {
              designation: d.subject ?? `${d.type === "devis" ? "Devis" : d.type === "avoir" ? "Avoir" : "Facture"} n° ${d.number} (repris de ${label})`,
              quantityX1000: 1000,
              unit: "forfait",
              unitPriceCents: d.totalHtCents,
              totalHtCents: d.totalHtCents,
              taxRateBp: docRate,
            },
          ];
      body.forEach((l, position) => {
        const priced = l.quantityX1000 !== 0 || l.totalHtCents !== 0;
        const bp = l.taxRateBp ?? docRate;
        lineRows.push({
          orgId: ctx.orgId,
          documentId: id,
          position,
          kind: priced ? "article" : "section",
          itemKind: priced && equipmentKindIn(l.designation) ? "produit" : null,
          designation: l.designation.slice(0, 500),
          quantityX1000: l.quantityX1000,
          unit: l.unit.slice(0, 20),
          unitPriceCents: l.unitPriceCents,
          taxRateId: rateId(bp),
          taxRateBp: bp,
          totalHtCents: l.totalHtCents,
        });
      });
      summary.documents++;
      if (d.type === "facture") summary.factures++;
      else if (d.type === "devis") summary.devis++;
      else summary.avoirs++;
    }
    await chunks(docRows, 300, (part) => tx.insert(documents).values(part));
    await chunks(lineRows, 1000, (part) => tx.insert(documentLines).values(part));
    summary.created.documentIds = [...docIds.values()];

    // Parc
    const wantedEq = new Set(input.equipments);
    const eqRows: (typeof equipments.$inferInsert)[] = [];
    for (const e of draft.equipments) {
      if (!wantedEq.has(e.key) || !docIds.has(e.docKey)) continue;
      const client = clientOf.get(e.clientKey);
      if (!client) continue;
      for (let i = 0; i < e.quantity; i++) {
        const id = crypto.randomUUID();
        eqRows.push({
          id,
          orgId: ctx.orgId,
          clientId: client.id,
          siteId: client.siteId,
          kind: e.kind,
          brand: e.brand,
          model: e.designation.slice(0, 120),
          powerKw: e.powerKw,
          installedOn: e.installedOn,
          qrToken: newQrToken(),
          notes: `Repris de la facture ${e.docNumber} (${label}). Complétez le fluide et la charge pour suivre les contrôles d'étanchéité.`,
          createdBy: ctx.userId,
        });
        summary.created.equipmentIds.push(id);
      }
    }
    await chunks(eqRows, 500, (part) => tx.insert(equipments).values(part));
    summary.equipments = eqRows.length;

    // Contrats d'entretien
    const choices = new Map(input.contracts.map((c) => [c.key, c]));
    for (const p of draft.contracts) {
      const choice = choices.get(p.key);
      const client = clientOf.get(p.clientKey);
      if (!choice || !client) continue;
      if (!p.docNumbers.some((n) => docs.some((d) => d.number === n))) continue;
      const every = Math.min(Math.max(Math.round(choice.visitEveryMonths), 1), 60);
      const next = /^\d{4}-\d{2}-\d{2}$/.test(choice.nextVisitOn) ? choice.nextVisitOn : addMonths(p.lastVisitOn, every);

      let contractId: string | null = null;
      if (p.existingId && stillThere.has(clientOf.get(p.clientKey)!.id)) {
        const [c] = await tx
          .select()
          .from(maintenanceContracts)
          .where(and(eq(maintenanceContracts.id, p.existingId), eq(maintenanceContracts.status, "actif"), isNull(maintenanceContracts.deletedAt)))
          .for("update");
        if (c) {
          contractId = c.id;
          if (!c.lastVisitOn || c.lastVisitOn < p.lastVisitOn) {
            summary.created.contractUpdates.push({ id: c.id, lastVisitOn: c.lastVisitOn, nextVisitOn: c.nextVisitOn });
            await tx
              .update(maintenanceContracts)
              .set({ lastVisitOn: p.lastVisitOn, nextVisitOn: addMonths(p.lastVisitOn, c.visitEveryMonths) })
              .where(eq(maintenanceContracts.id, c.id));
            summary.contractsUpdated++;
          }
        }
      }
      if (!contractId) {
        contractId = crypto.randomUUID();
        await tx.insert(maintenanceContracts).values({
          id: contractId,
          orgId: ctx.orgId,
          clientId: client.id,
          siteId: client.siteId,
          title: p.title,
          startOn: p.firstVisitOn,
          tacitRenewal: true,
          visitEveryMonths: every,
          lastVisitOn: p.lastVisitOn,
          nextVisitOn: next,
          billing: "aucune",
          priceCents: 0,
          billEveryMonths: 12,
          notes: `Repris de ${label} d'après les factures d'entretien ${p.docNumbers.join(", ")}. Dernière visite facturée ${(p.priceCents / 100).toFixed(2).replace(".", ",")} € HT.`,
          createdBy: ctx.userId,
        });
        summary.created.contractIds.push(contractId);
        summary.contractsCreated++;
      }
      // Appareils du client rattachés au contrat, et date du dernier entretien.
      const clientEquipments = await tx
        .select({ id: equipments.id, lastServiceOn: equipments.lastServiceOn })
        .from(equipments)
        .where(and(eq(equipments.clientId, client.id), eq(equipments.status, "en_service"), isNull(equipments.deletedAt)));
      if (clientEquipments.length) {
        await tx
          .insert(contractEquipments)
          .values(clientEquipments.map((e) => ({ contractId: contractId!, equipmentId: e.id, orgId: ctx.orgId })))
          .onConflictDoNothing();
        for (const e of clientEquipments) {
          if (e.lastServiceOn && e.lastServiceOn >= p.lastVisitOn) continue;
          if (!summary.created.equipmentIds.includes(e.id)) summary.created.serviceUpdates.push({ id: e.id, lastServiceOn: e.lastServiceOn });
          await tx.update(equipments).set({ lastServiceOn: p.lastVisitOn }).where(eq(equipments.id, e.id));
        }
      }
    }

    await tx
      .update(historyImports)
      .set({ status: "applique", summary, appliedAt: now, appliedBy: ctx.userId })
      .where(eq(historyImports.id, imp.id));
    return publicSummary(summary);
  });
}

// ─── Annulation ───────────────────────────────────────────────────────────

/**
 * Annule un import validé : retire ses documents, les appareils et contrats créés, et archive les
 * clients créés qui n'ont rien d'autre. Refusé si quelque chose a été fait ici depuis
 * (règlement, facture tirée d'un devis repris, intervention…).
 */
export async function cancelHistoryImport(ctx: Ctx, id: string): Promise<void> {
  assertRights(ctx);
  await withTenant(ctx.orgId, async (tx) => {
    const [imp] = await tx
      .select()
      .from(historyImports)
      .where(and(eq(historyImports.id, id), isNull(historyImports.deletedAt)))
      .for("update");
    if (!imp) throw new NotFoundError("Import introuvable");
    const summary = imp.summary as StoredSummary | null;
    if (imp.status !== "applique" || !summary || summary.cancelledAt) throw new HistoryImportError("Seul un import validé peut être annulé.");
    const c = summary.created;
    const docIds = (await tx.select({ id: documents.id }).from(documents).where(eq(documents.importId, imp.id))).map((d) => d.id);

    if (docIds.length) {
      const [pay] = await tx.select({ id: documentPayments.id }).from(documentPayments).where(inArray(documentPayments.documentId, docIds)).limit(1);
      const [child] = await tx
        .select({ id: documents.id })
        .from(documents)
        .where(and(inArray(documents.sourceId, docIds), isNull(documents.importId)))
        .limit(1);
      const [inter] = await tx.select({ id: interventions.id }).from(interventions).where(inArray(interventions.documentId, docIds)).limit(1);
      if (pay || child || inter) {
        throw new HistoryImportError(
          "Impossible d'annuler : des documents repris ont déjà servi ici (règlement, facture, avoir ou intervention). Corrigez-les un par un.",
        );
      }
    }
    if (c.equipmentIds.length) {
      const [used] = await tx.select({ id: interventionEquipments.equipmentId }).from(interventionEquipments).where(inArray(interventionEquipments.equipmentId, c.equipmentIds)).limit(1);
      if (used) throw new HistoryImportError("Impossible d'annuler : un appareil repris a déjà une intervention.");
    }
    if (c.contractIds.length) {
      const [inter] = await tx.select({ id: interventions.id }).from(interventions).where(inArray(interventions.contractId, c.contractIds)).limit(1);
      const [inv] = await tx.select({ id: documents.id }).from(documents).where(inArray(documents.contractId, c.contractIds)).limit(1);
      if (inter || inv) throw new HistoryImportError("Impossible d'annuler : un contrat repris a déjà une visite ou une facture.");
    }

    if (docIds.length) await chunks(docIds, 500, (part) => tx.delete(documents).where(inArray(documents.id, part)));
    if (c.contractIds.length) await tx.delete(maintenanceContracts).where(inArray(maintenanceContracts.id, c.contractIds));
    for (const u of c.contractUpdates) {
      await tx.update(maintenanceContracts).set({ lastVisitOn: u.lastVisitOn, nextVisitOn: u.nextVisitOn }).where(eq(maintenanceContracts.id, u.id));
    }
    for (const u of c.serviceUpdates) await tx.update(equipments).set({ lastServiceOn: u.lastServiceOn }).where(eq(equipments.id, u.id));
    if (c.equipmentIds.length) {
      await tx.delete(contractEquipments).where(inArray(contractEquipments.equipmentId, c.equipmentIds));
      await chunks(c.equipmentIds, 500, (part) => tx.delete(equipments).where(inArray(equipments.id, part)));
    }
    // Clients créés par l'import : archivés s'il ne leur reste rien.
    for (const clientId of c.clientIds) {
      const rows = (await tx.execute(sql`
        select exists (select 1 from documents where client_id = ${clientId} and deleted_at is null)
          or exists (select 1 from equipments where client_id = ${clientId} and deleted_at is null)
          or exists (select 1 from maintenance_contracts where client_id = ${clientId} and deleted_at is null)
          or exists (select 1 from interventions where client_id = ${clientId} and deleted_at is null) as busy`)) as unknown as { rows: { busy: boolean }[] };
      if (rows.rows[0]?.busy) continue;
      await tx.update(clients).set({ deletedAt: new Date() }).where(eq(clients.id, clientId));
      await tx.update(sites).set({ deletedAt: new Date() }).where(eq(sites.clientId, clientId));
    }
    await tx
      .update(historyImports)
      .set({ status: "abandonne", summary: { ...summary, cancelledAt: new Date().toISOString() } })
      .where(eq(historyImports.id, imp.id));
  });
}

export function isHistoryError(err: unknown): err is HistoryImportError {
  return err instanceof HistoryImportError;
}

