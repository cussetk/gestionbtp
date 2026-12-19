/**
 * Lot D — Devis, factures, factures d'acompte et avoirs.
 *
 * Règles appliquées :
 *  - un brouillon n'a pas de numéro ; le numéro est attribué à la validation, dans la même
 *    transaction que le verrouillage du document (séquence continue, sans trou ni doublon) ;
 *  - un document validé est figé (instantané) : on ne le modifie plus, on le corrige par un avoir ;
 *  - la validation est refusée tant qu'une mention obligatoire manque dans les réglages.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { getDb, withTenant, type Tx } from "@/db";
import {
  catalogItems,
  clients,
  companyLogos,
  documentLines,
  documentOptions,
  documentPayments,
  documents,
  primeTypes,
  documentSignatures,
  sites,
  taxRates,
  type DocumentLineRow,
  type DocumentOptionRow,
  type DocumentRow,
} from "@/db/schema";
import { assertCan, can, type Permission } from "@/lib/permissions";
import { checkCompliance } from "@/lib/compliance";
import { addDays, formatIsoDate, localDate } from "@/lib/dates";
import {
  balanceDue,
  displayStatus,
  lineTotal,
  OPTION_KINDS,
  optionEffect,
  optionKindsFor,
  priceDocument,
  type DisplayStatus,
  type DocKind,
  type DocStatus,
  splitDepositTtc,
} from "@/lib/documents";
import { formatRate } from "@/lib/tax";
import { normalizeSearch } from "@/lib/text";
import { buildFacturX, type FxCategory } from "@/lib/facturx";
import type { DocumentDraftInput, PaymentRecordInput } from "@/lib/validation";
import { NotFoundError, type Ctx } from "./clients";
import { notifyOrg, safely } from "./notifications";
import { allocateNumber, loadBundle, type SettingsBundle } from "./settings";
import { buildDocData, fromSnapshot, snapshotHash, toSnapshot, type DocSnapshot } from "./pdf/build";
import { renderDocumentPdf, type DocSignature } from "./pdf/document";
import { stampIfDemo } from "./pdf/demo-stamp";

export class DocumentError extends Error {
  constructor(
    message: string,
    public details: string[] = [],
    /** Document resté en brouillon à terminer (lien proposé à l'utilisateur). */
    public draftId: string | null = null,
  ) {
    super(message);
  }
}

/** Contenu figé à la validation. */
type StoredSnapshot = { data: DocSnapshot; facturx: string | null };

// ─── Droits ────────────────────────────────────────────────────────────────

type Action = "voir" | "modifier" | "valider";

function permissionFor(type: DocKind, action: Action): Permission {
  if (type === "devis") return action === "voir" ? "devis.voir" : action === "modifier" ? "devis.modifier" : "devis.envoyer";
  return action === "voir" ? "factures.voir" : "factures.emettre";
}

function assertDocRight(ctx: Ctx, type: DocKind, action: Action) {
  assertCan(ctx, permissionFor(type, action));
}

// ─── Lecture ───────────────────────────────────────────────────────────────

export type DocumentListRow = Pick<
  DocumentRow,
  | "id"
  | "type"
  | "status"
  | "number"
  | "subject"
  | "issueDate"
  | "validUntil"
  | "dueDate"
  | "totalHtCents"
  | "totalTtcCents"
  | "paidCents"
  | "creditedCents"
  | "deductionCents"
  | "primeCents"
  | "primePaidCents"
  | "createdAt"
  | "clientId"
  | "importSource"
  | "variantLabel"
> & { clientName: string; display: DisplayStatus };

/** Devis : liste avec statut affiché (à signer, expiré, accepté à facturer, facturé…). */
export async function listDocuments(
  ctx: Ctx,
  opts: { family: "devis" | "factures"; clientId?: string; q?: string; limit?: number },
): Promise<{ rows: DocumentListRow[]; today: string }> {
  const types: DocKind[] = opts.family === "devis" ? ["devis"] : ["facture", "acompte", "avoir"];
  assertCan(ctx, opts.family === "devis" ? "devis.voir" : "factures.voir");
  return withTenant(ctx.orgId, async (tx) => {
    const today = await orgToday(tx, ctx.orgId);
    const conditions = [isNull(documents.deletedAt), inArray(documents.type, types)];
    if (opts.clientId) conditions.push(eq(documents.clientId, opts.clientId));
    const terms = normalizeSearch(opts.q).split(" ").filter(Boolean).slice(0, 5);
    for (const t of terms) {
      const p = `%${t}%`;
      conditions.push(
        sql`(lower(coalesce(${documents.number}, '')) like ${p} or ${clients.searchText} like ${p} or lower(coalesce(${documents.subject}, '')) like ${p})`,
      );
    }
    const rows = await tx
      .select({
        id: documents.id,
        type: documents.type,
        status: documents.status,
        number: documents.number,
        subject: documents.subject,
        issueDate: documents.issueDate,
        validUntil: documents.validUntil,
        dueDate: documents.dueDate,
        totalHtCents: documents.totalHtCents,
        totalTtcCents: documents.totalTtcCents,
        paidCents: documents.paidCents,
        creditedCents: documents.creditedCents,
        deductionCents: documents.deductionCents,
        primeCents: documents.primeCents,
        primePaidCents: documents.primePaidCents,
        createdAt: documents.createdAt,
        clientId: documents.clientId,
        importSource: documents.importSource,
        variantLabel: documents.variantLabel,
        closedReason: documents.closedReason,
        clientName: clients.displayName,
        invoiced: sql<boolean>`("documents"."imported_invoiced" or exists (select 1 from documents f where f.source_id = "documents"."id" and f.type = 'facture' and f.status <> 'brouillon' and f.deleted_at is null))`,
      })
      .from(documents)
      .innerJoin(clients, eq(clients.id, documents.clientId))
      .where(and(...conditions))
      .orderBy(desc(documents.createdAt))
      .limit(Math.min(opts.limit ?? 300, 1000));
    return {
      today,
      rows: rows.map(({ invoiced, closedReason, ...r }) => ({
        ...r,
        display: displayStatus({ ...r, type: r.type as DocKind, invoiced, closedReason }, today),
      })) as DocumentListRow[],
    };
  });
}

async function orgToday(tx: Tx, orgId: string): Promise<string> {
  const rows = await tx.execute(sql`select timezone from organizations where id = ${orgId}`);
  const tz = (rows as unknown as { rows: { timezone: string }[] }).rows[0]?.timezone ?? "Europe/Paris";
  return localDate(tz);
}

export type DocumentDetail = Awaited<ReturnType<typeof loadDetail>>;

async function loadDetail(tx: Tx, ctx: Ctx, id: string) {
  const [doc] = await tx
    .select()
    .from(documents)
    .where(and(eq(documents.id, id), isNull(documents.deletedAt)));
  if (!doc) throw new NotFoundError("Document introuvable");
  assertDocRight(ctx, doc.type as DocKind, "voir");
  const lines = await tx.select().from(documentLines).where(eq(documentLines.documentId, id)).orderBy(asc(documentLines.position));
  const options = await loadOptions(tx, id);
  const [client] = await tx.select().from(clients).where(eq(clients.id, doc.clientId));
  const [site] = doc.siteId ? await tx.select().from(sites).where(eq(sites.id, doc.siteId)) : [];
  const payments = await tx.select().from(documentPayments).where(eq(documentPayments.documentId, id)).orderBy(asc(documentPayments.paidOn));
  const [signature] = await tx
    .select({
      signerName: documentSignatures.signerName,
      via: documentSignatures.via,
      signedAt: documentSignatures.signedAt,
      attestationSigned: documentSignatures.attestationSigned,
      hasImage: sql<boolean>`${documentSignatures.image} is not null`,
    })
    .from(documentSignatures)
    .where(eq(documentSignatures.documentId, id));
  const [source] = doc.sourceId
    ? await tx
        .select({ id: documents.id, type: documents.type, number: documents.number, status: documents.status })
        .from(documents)
        .where(eq(documents.id, doc.sourceId))
    : [];
  const children = await tx
    .select({
      id: documents.id,
      type: documents.type,
      number: documents.number,
      status: documents.status,
      totalTtcCents: documents.totalTtcCents,
      issueDate: documents.issueDate,
    })
    .from(documents)
    .where(and(eq(documents.sourceId, id), isNull(documents.deletedAt)))
    .orderBy(asc(documents.createdAt));
  const today = await orgToday(tx, ctx.orgId);
  const invoiced = doc.importedInvoiced || children.some((c) => c.type === "facture" && c.status !== "brouillon");
  const showCost = can(ctx, "prix.achat");
  return {
    doc,
    lines: lines.map((l) => (showCost ? l : { ...l, unitCostCents: null })),
    options,
    client,
    site: site ?? null,
    payments,
    signature: signature ?? null,
    source: source ?? null,
    children,
    today,
    display: displayStatus({ ...doc, type: doc.type as DocKind, invoiced }, today),
    showCost,
  };
}

export async function getDocument(ctx: Ctx, id: string): Promise<DocumentDetail> {
  return withTenant(ctx.orgId, (tx) => loadDetail(tx, ctx, id));
}

/** Données utiles à l'éditeur : taux de TVA actifs, régime, réglages de devis. */
export async function editorOptions(ctx: Ctx) {
  return withTenant(ctx.orgId, async (tx) => {
    const bundle = await loadBundle(tx, ctx.orgId);
    return {
      taxRates: bundle.taxRates
        .filter((r) => r.active)
        .map((r) => ({ id: r.id, label: r.label, rateBp: r.rateBp, isDefault: r.isDefault, requiresAttestation: r.requiresAttestation })),
      franchise: bundle.settings.vatRegime === "franchise",
      quoteValidityDays: bundle.settings.quoteValidityDays,
      depositPercent: bundle.settings.depositPercent,
      timezone: bundle.org.timezone,
      showCost: can(ctx, "prix.achat"),
      /** Coût horaire de la main-d'œuvre (réglages des chantiers), pour estimer la marge des heures. */
      labourHourCostCents: can(ctx, "prix.achat") ? bundle.settings.labourHourCostCents : null,
      primeTypes: await tx
        .select({
          id: primeTypes.id,
          name: primeTypes.name,
          label: primeTypes.label,
          payer: primeTypes.payer,
          defaultAmountCents: primeTypes.defaultAmountCents,
          defaultPercentBp: primeTypes.defaultPercentBp,
          treatment: primeTypes.treatment,
          mentions: primeTypes.mentions,
        })
        .from(primeTypes)
        .where(and(eq(primeTypes.active, true), isNull(primeTypes.deletedAt)))
        .orderBy(asc(primeTypes.name)),
    };
  });
}

// ─── Brouillons ───────────────────────────────────────────────────────────

/**
 * Crée ou met à jour un brouillon (idempotent sur l'id fourni par l'appareil).
 * Les taux de TVA sont relus en base : l'écran ne peut pas les imposer. Le coût d'achat saisi
 * n'est retenu qu'avec le droit « prix d'achat » ; sinon on garde celui du catalogue ou celui
 * déjà enregistré sur la ligne (un technicien ne l'efface pas en modifiant le devis).
 */
export async function saveDraft(ctx: Ctx, input: DocumentDraftInput): Promise<{ id: string }> {
  assertDocRight(ctx, input.type, "modifier");
  return withTenant(ctx.orgId, async (tx) => {
    const [existing] = await tx.select().from(documents).where(eq(documents.id, input.id)).for("update");
    if (existing) {
      if (existing.deletedAt) throw new NotFoundError("Document introuvable");
      if (existing.status !== "brouillon") throw new DocumentError("Ce document est validé : il ne peut plus être modifié.");
      if (existing.type !== input.type) throw new DocumentError("Type de document incohérent");
    }
    const [client] = await tx
      .select({ id: clients.id })
      .from(clients)
      .where(and(eq(clients.id, input.clientId), isNull(clients.deletedAt)));
    if (!client) throw new NotFoundError("Client introuvable");
    if (input.siteId) {
      const [site] = await tx
        .select({ id: sites.id })
        .from(sites)
        .where(and(eq(sites.id, input.siteId), eq(sites.clientId, input.clientId), isNull(sites.deletedAt)));
      if (!site) throw new NotFoundError("Lieu d'intervention introuvable pour ce client");
    }

    const bundle = await loadBundle(tx, ctx.orgId);
    const franchise = bundle.settings.vatRegime === "franchise";
    const rates = new Map(bundle.taxRates.map((r) => [r.id, r]));
    const defaultRate = bundle.taxRates.find((r) => r.isDefault && r.active) ?? null;

    const itemIds = [...new Set(input.lines.map((l) => l.itemId).filter((v): v is string => !!v))];
    const items = new Map(
      itemIds.length
        ? (
            await tx
              .select({ id: catalogItems.id, kind: catalogItems.kind, cost: catalogItems.purchasePriceCents })
              .from(catalogItems)
              .where(inArray(catalogItems.id, itemIds))
          ).map((i) => [i.id, i])
        : [],
    );

    const costEditable = can(ctx, "prix.achat");
    const previousCost = new Map<string, number>();
    if (existing && !costEditable) {
      const prev = await tx
        .select({ designation: documentLines.designation, unitPriceCents: documentLines.unitPriceCents, cost: documentLines.unitCostCents })
        .from(documentLines)
        .where(eq(documentLines.documentId, input.id));
      for (const p of prev) if (p.cost != null) previousCost.set(`${p.designation}|${p.unitPriceCents}`, p.cost);
    }

    const newLines = input.lines.map((l, position) => {
      const item = l.itemId ? items.get(l.itemId) : undefined;
      const unitCostCents =
        l.kind === "section"
          ? null
          : costEditable
            ? (l.unitCostCents ?? item?.cost ?? null)
            : (item?.cost ?? previousCost.get(`${l.designation}|${l.unitPriceCents}`) ?? null);
      let rate = l.taxRateId ? rates.get(l.taxRateId) : defaultRate;
      if (!rate || (!rate.active && rate.id !== l.taxRateId)) rate = defaultRate ?? undefined;
      const taxRateId = franchise || l.kind === "section" ? null : (rate?.id ?? null);
      const taxRateBp = franchise || l.kind === "section" ? 0 : (rate?.rateBp ?? 0);
      const base = {
        kind: l.kind,
        quantityX1000: l.kind === "section" ? 0 : l.quantityX1000,
        unitPriceCents: l.kind === "section" ? 0 : l.unitPriceCents,
        discountBp: l.kind === "section" ? 0 : l.discountBp,
      };
      return {
        orgId: ctx.orgId,
        documentId: input.id,
        position,
        ...base,
        itemId: item ? item.id : null,
        itemKind: item ? item.kind : l.itemKind,
        designation: l.designation || (l.kind === "section" ? "Section" : ""),
        description: l.kind === "section" ? null : l.description,
        unit: l.unit,
        taxRateId,
        taxRateBp,
        unitCostCents,
        totalHtCents: lineTotal(base),
      };
    });

    const validUntil =
      input.type === "devis"
        ? (input.validUntil ?? existing?.validUntil ?? addDays(localDate(bundle.org.timezone), bundle.settings.quoteValidityDays))
        : null;
    if (!existing) {
      await tx.insert(documents).values({ id: input.id, orgId: ctx.orgId, type: input.type, clientId: input.clientId, createdBy: ctx.userId });
    }
    await tx.delete(documentLines).where(and(eq(documentLines.documentId, input.id), ne(documentLines.kind, "deduction")));
    if (newLines.length) await tx.insert(documentLines).values(newLines);
    await saveOptions(tx, ctx.orgId, input.id, input.type, input.options);
    await tx
      .update(documents)
      .set({
        clientId: input.clientId,
        siteId: input.siteId,
        subject: input.subject,
        validUntil,
        workStartDate: input.type === "devis" ? input.workStartDate : null,
        workDuration: input.type === "devis" ? input.workDuration : null,
        serviceDate: input.type === "devis" ? null : input.serviceDate,
        purchaseOrderRef: input.purchaseOrderRef,
        publicNotes: input.publicNotes,
        internalNotes: input.internalNotes,
      })
      .where(eq(documents.id, input.id));
    await recompute(tx, ctx.orgId, input.id);
    return { id: input.id };
  });
}

// ─── Options de fin de document ───────────────────────────────────────────

async function loadOptions(tx: Tx, id: string): Promise<DocumentOptionRow[]> {
  return tx.select().from(documentOptions).where(eq(documentOptions.documentId, id)).orderBy(asc(documentOptions.position));
}

/** Remplace les options d'un brouillon ; une prime reprend les réglages de son type enregistré. */
async function saveOptions(tx: Tx, orgId: string, documentId: string, type: DocKind, input: DocumentDraftInput["options"]) {
  const allowed = new Set(optionKindsFor(type));
  const kept = input.filter((o) => allowed.has(o.kind));
  const typeIds = [...new Set(kept.map((o) => o.primeTypeId).filter((v): v is string => !!v))];
  const types = new Map(typeIds.length ? (await tx.select().from(primeTypes).where(inArray(primeTypes.id, typeIds))).map((t) => [t.id, t]) : []);
  await tx.delete(documentOptions).where(eq(documentOptions.documentId, documentId));
  if (!kept.length) return;
  await tx.insert(documentOptions).values(
    kept.map((o, position) => {
      const pt = o.kind === "prime" && o.primeTypeId ? types.get(o.primeTypeId) : undefined;
      const treatment = o.kind === "prime" ? (pt?.treatment ?? "avancee") : null;
      const effect = optionEffect({ kind: o.kind, effect: o.effect, treatment });
      const hasValue = o.percentBp != null || o.amountCents != null;
      return {
        orgId,
        documentId,
        position,
        kind: o.kind,
        effect,
        label: o.label || pt?.label || OPTION_KINDS[o.kind].defaultLabel || "Option",
        percentBp: o.percentBp,
        amountCents: o.percentBp != null ? null : hasValue ? o.amountCents : effect === "mention" ? null : 0,
        primeTypeId: pt?.id ?? null,
        payer: pt?.payer ?? null,
        treatment,
        delayDays: o.kind === "prime" ? (pt?.paymentDelayDays ?? 60) : null,
        mentions: o.mentions ?? pt?.mentions ?? null,
      };
    }),
  );
}

/**
 * Recalcule un document : lignes de remise (une par taux), montants des options, totaux et déductions.
 * Seul point d'écriture des totaux, pour que l'éditeur, le PDF et la comptabilité restent d'accord.
 */
async function recompute(tx: Tx, orgId: string, id: string) {
  const lines = await tx.select().from(documentLines).where(eq(documentLines.documentId, id)).orderBy(asc(documentLines.position));
  const options = await loadOptions(tx, id);
  const priced = priceDocument(
    lines,
    options.map((o) => ({ kind: o.kind, effect: o.effect, percentBp: o.percentBp, amountCents: o.amountCents, treatment: o.treatment })),
  );
  await tx.delete(documentLines).where(and(eq(documentLines.documentId, id), eq(documentLines.kind, "remise")));
  const body = lines.filter((l) => l.kind === "article" || l.kind === "section");
  const deductions = lines.filter((l) => l.kind === "deduction");
  let position = body.length;
  const rates = new Map<number, Set<number>>();
  for (const d of priced.discountLines) rates.set(d.optionIndex, (rates.get(d.optionIndex) ?? new Set()).add(d.taxRateBp));
  if (priced.discountLines.length) {
    await tx.insert(documentLines).values(
      priced.discountLines.map((d) => {
        const o = options[d.optionIndex];
        const pct = o.percentBp != null ? ` ${formatRate(o.percentBp)}` : "";
        return {
          orgId,
          documentId: id,
          position: position++,
          kind: "remise" as const,
          designation: `${o.label}${pct}${(rates.get(d.optionIndex)?.size ?? 0) > 1 ? ` (TVA ${formatRate(d.taxRateBp)})` : ""}`,
          quantityX1000: 1000,
          unit: "forfait",
          unitPriceCents: d.amountCents,
          taxRateId: d.taxRateId,
          taxRateBp: d.taxRateBp,
          totalHtCents: d.amountCents,
        };
      }),
    );
  }
  for (const d of deductions) {
    if (d.position !== position) await tx.update(documentLines).set({ position }).where(eq(documentLines.id, d.id));
    position++;
  }
  for (const [i, o] of options.entries()) {
    if (o.computedCents !== priced.amounts[i]) await tx.update(documentOptions).set({ computedCents: priced.amounts[i] }).where(eq(documentOptions.id, o.id));
  }
  await tx
    .update(documents)
    .set({
      totalHtCents: priced.totalHtCents,
      totalTaxCents: priced.totalTaxCents,
      totalTtcCents: priced.totalTtcCents,
      totalCostCents: priced.totalCostCents,
      discountCents: priced.discountCents,
      deductionCents: priced.deductionCents,
      primeCents: priced.primeCents,
    })
    .where(eq(documents.id, id));
}

/** Copie les options d'un document vers un autre (devis → facture, duplicata, avoir). */
async function copyOptions(tx: Tx, orgId: string, fromId: string, toId: string, keep: (o: DocumentOptionRow) => boolean) {
  const options = (await loadOptions(tx, fromId)).filter(keep);
  if (!options.length) return;
  await tx.insert(documentOptions).values(
    options.map((o, position) => ({
      orgId,
      documentId: toId,
      position,
      kind: o.kind,
      effect: o.effect,
      label: o.label,
      percentBp: o.percentBp,
      amountCents: o.amountCents,
      primeTypeId: o.primeTypeId,
      payer: o.payer,
      treatment: o.treatment,
      delayDays: o.delayDays,
      mentions: o.mentions,
    })),
  );
}

/** Supprime un brouillon (jamais numéroté : aucune trace légale à conserver). */
export async function deleteDraft(ctx: Ctx, id: string): Promise<{ type: DocKind }> {
  return withTenant(ctx.orgId, async (tx) => {
    const [doc] = await tx.select().from(documents).where(and(eq(documents.id, id), isNull(documents.deletedAt)));
    if (!doc) throw new NotFoundError("Document introuvable");
    assertDocRight(ctx, doc.type as DocKind, "modifier");
    if (doc.status !== "brouillon") throw new DocumentError("Un document validé ne peut pas être supprimé. Pour une facture, faites un avoir.");
    await tx.delete(documents).where(eq(documents.id, id));
    return { type: doc.type as DocKind };
  });
}

// ─── Validation (numérotation et verrouillage) ────────────────────────────

async function loadLogo(tx: Tx) {
  const [logo] = await tx.select().from(companyLogos);
  return logo ? { data: logo.data, mime: logo.mime, width: logo.width, height: logo.height } : null;
}

function complianceErrors(bundle: SettingsBundle, hasLogo: boolean): string[] {
  return checkCompliance({
    org: bundle.org,
    settings: bundle.settings,
    activeTaxRates: bundle.taxRates.filter((r) => r.active).length,
    hasLogo,
  })
    .filter((i) => i.level === "bloquant")
    .map((i) => `${i.label} : ${i.why}`);
}

/** `opts.at` : date d'émission imposée (données de démonstration uniquement, jamais exposé aux formulaires). */
export async function finalizeDocument(ctx: Ctx, id: string, opts: { at?: Date } = {}): Promise<{ number: string }> {
  return withTenant(ctx.orgId, async (tx) => {
    const [doc] = await tx
      .select()
      .from(documents)
      .where(and(eq(documents.id, id), isNull(documents.deletedAt)))
      .for("update");
    if (!doc) throw new NotFoundError("Document introuvable");
    const type = doc.type as DocKind;
    assertDocRight(ctx, type, "valider");
    if (doc.status !== "brouillon") throw new DocumentError("Ce document est déjà validé.");

    const bundle = await loadBundle(tx, ctx.orgId);
    const logo = await loadLogo(tx);
    const missing = complianceErrors(bundle, !!logo);
    if (missing.length) {
      throw new DocumentError("Des mentions obligatoires manquent dans vos réglages. Complétez-les avant de valider.", missing);
    }

    const lines = await tx.select().from(documentLines).where(eq(documentLines.documentId, id)).orderBy(asc(documentLines.position));
    const articles = lines.filter((l) => l.kind === "article");
    const problems: string[] = [];
    if (articles.length === 0) problems.push("Ajoutez au moins une ligne chiffrée.");
    if (articles.some((l) => !l.designation.trim())) problems.push("Chaque ligne doit avoir une désignation.");
    if (articles.some((l) => l.quantityX1000 === 0)) problems.push("Une ligne a une quantité nulle.");
    if (doc.totalTtcCents <= 0) problems.push("Le montant total doit être positif.");
    if (doc.totalTtcCents - doc.deductionCents - doc.primeCents < 0) problems.push("Les déductions et primes dépassent le total : le reste à payer serait négatif.");
    const options = await loadOptions(tx, id);
    if (options.some((o) => !o.label.trim())) problems.push("Chaque option doit avoir un libellé.");
    const [client] = await tx.select().from(clients).where(eq(clients.id, doc.clientId));
    if (type !== "devis" && (!client.addressLine1 || !client.postalCode || !client.city)) {
      problems.push("L'adresse de facturation du client est obligatoire sur une facture : complétez la fiche client.");
    }
    if (type !== "devis" && client.type === "professionnel" && !client.companyName) problems.push("Raison sociale du client manquante.");

    let source: DocumentRow | null = null;
    if (doc.sourceId) {
      [source] = await tx.select().from(documents).where(eq(documents.id, doc.sourceId)).for("update");
    }
    if (type === "avoir") {
      if (!source || source.status === "brouillon") problems.push("Un avoir doit se rattacher à une facture émise.");
      else if (doc.totalTtcCents > source.totalTtcCents - source.creditedCents) {
        problems.push(`L'avoir dépasse le montant restant de la facture (${formatEurosPlain(source.totalTtcCents - source.creditedCents)}).`);
      }
    }
    if (problems.length) throw new DocumentError("Ce document ne peut pas encore être validé.", problems);

    const tz = bundle.org.timezone;
    const now = opts.at ?? new Date();
    const issueDate = localDate(tz, now);
    const number = await allocateNumber(tx, ctx.orgId, type, now, tz);
    const patch: Partial<DocumentRow> = { status: "finalise", number, issueDate, finalizedAt: now, finalizedBy: ctx.userId };
    if (type === "devis") {
      patch.validUntil = doc.validUntil && doc.validUntil >= issueDate ? doc.validUntil : addDays(issueDate, bundle.settings.quoteValidityDays);
    } else if (type === "avoir") {
      patch.serviceDate = null;
    } else {
      patch.serviceDate = doc.serviceDate ?? issueDate;
      patch.dueDate = addDays(issueDate, bundle.settings.paymentTermsDays);
    }
    const finalDoc = { ...doc, ...patch } as DocumentRow;

    const [site] = doc.siteId ? await tx.select().from(sites).where(eq(sites.id, doc.siteId)) : [];
    let sourceInfo: Parameters<typeof buildDocData>[0]["source"] = null;
    if (source) {
      const [sig] = await tx
        .select({ attestationSigned: documentSignatures.attestationSigned, signedAt: documentSignatures.signedAt })
        .from(documentSignatures)
        .where(eq(documentSignatures.documentId, source.id));
      sourceInfo = {
        type: source.type as DocKind,
        number: source.number,
        attestationSigned: sig?.attestationSigned ?? false,
        signedAt: sig ? formatIsoDate(localDate(tz, sig.signedAt)) : null,
      };
    }
    const data = buildDocData({ bundle, logo, doc: finalDoc, lines, options, client, site: site ?? null, source: sourceInfo });
    const snapshot: StoredSnapshot = {
      data: toSnapshot(data),
      facturx: type === "devis" ? null : facturXFor(bundle, finalDoc, lines, options, client, site ?? null, source?.number ?? null),
    };
    await tx
      .update(documents)
      .set({ ...patch, snapshot, snapshotSha256: snapshotHash(snapshot.data) })
      .where(eq(documents.id, id));
    if (type === "avoir" && source) {
      await tx
        .update(documents)
        .set({ creditedCents: source.creditedCents + doc.totalTtcCents })
        .where(eq(documents.id, source.id));
    }
    return { number };
  });
}

function formatEurosPlain(cents: number) {
  return `${(cents / 100).toFixed(2).replace(".", ",")} €`;
}

function facturXFor(
  bundle: SettingsBundle,
  doc: DocumentRow,
  lines: DocumentLineRow[],
  options: DocumentOptionRow[],
  client: typeof clients.$inferSelect,
  site: typeof sites.$inferSelect | null,
  sourceNumber: string | null,
): string {
  const { org, settings: s } = bundle;
  const franchise = s.vatRegime === "franchise";
  const rates = new Map(bundle.taxRates.map((r) => [r.id, r]));
  const category = (l: DocumentLineRow): FxCategory => {
    const r = l.taxRateId ? rates.get(l.taxRateId) : null;
    if (r?.kind === "autoliquidation") return "AE";
    if (franchise || l.taxRateBp === 0) return "E";
    return "S";
  };
  const reason = (cat: FxCategory, rateId: string | null) =>
    cat === "S" ? null : franchise ? "TVA non applicable, art. 293 B du CGI" : ((rateId ? rates.get(rateId)?.mention : null) ?? "Exonération de TVA");
  const priced = lines.filter((l) => l.kind !== "section");
  const groups = new Map<string, { category: FxCategory; rateBp: number; baseCents: number; reasonId: string | null }>();
  for (const l of priced) {
    const cat = category(l);
    const key = `${cat}-${l.taxRateBp}`;
    const g = groups.get(key) ?? { category: cat, rateBp: l.taxRateBp, baseCents: 0, reasonId: l.taxRateId };
    g.baseCents += l.totalHtCents;
    groups.set(key, g);
  }
  return buildFacturX({
    number: doc.number!,
    typeCode: doc.type === "avoir" ? "381" : doc.type === "acompte" ? "386" : "380",
    issueDate: doc.issueDate!,
    serviceDate: doc.serviceDate,
    dueDate: doc.dueDate,
    // Déductions après TVA (prorata, primes avancées) : hors totaux de la facture, indiquées en note.
    notes: [
      ...options
        .filter((o) => o.effect === "net_a_payer" && o.computedCents > 0)
        .map((o) => `${o.label}${o.payer ? ` (${o.payer})` : ""} déduit du reste à payer : ${formatEurosPlain(o.computedCents)}`),
      ...(doc.deductionCents + doc.primeCents > 0 ? [`Net à payer par le client : ${formatEurosPlain(doc.totalTtcCents - doc.deductionCents - doc.primeCents)}`] : []),
    ],
    seller: {
      name: org.name,
      siren: org.siret ? org.siret.slice(0, 9) : null,
      vatNumber: franchise ? null : s.vatNumber,
      line1: org.addressLine1,
      line2: org.addressLine2,
      postcode: org.postalCode,
      city: org.city,
      iban: s.iban,
      bic: s.bic,
    },
    buyer: {
      name: client.displayName,
      siren: client.type === "professionnel" && client.siret ? client.siret.slice(0, 9) : null,
      line1: client.addressLine1,
      line2: client.addressLine2,
      postcode: client.postalCode,
      city: client.city,
    },
    shipTo: site ? { name: site.label, line1: site.addressLine1, line2: site.addressLine2, postcode: site.postalCode, city: site.city } : null,
    purchaseOrderRef: doc.purchaseOrderRef,
    precedingInvoice: doc.type === "avoir" ? sourceNumber : null,
    lines: priced.map((l) => ({
      name: l.designation,
      quantityX1000: l.quantityX1000 || 1000,
      unit: l.unit,
      netUnitPriceCents: l.quantityX1000 ? Math.round((l.totalHtCents * 1000) / l.quantityX1000) : l.totalHtCents,
      totalCents: l.totalHtCents,
      category: category(l),
      rateBp: category(l) === "S" ? l.taxRateBp : 0,
    })),
    taxes: [...groups.values()].map((g) => ({
      category: g.category,
      rateBp: g.category === "S" ? g.rateBp : 0,
      baseCents: g.baseCents,
      vatCents: g.category === "S" ? Math.round((g.baseCents * g.rateBp) / 10000) : 0,
      exemptionReason: reason(g.category, g.reasonId),
    })),
    totals: { htCents: doc.totalHtCents, taxCents: doc.totalTaxCents, ttcCents: doc.totalTtcCents },
    paymentTerms: doc.type === "avoir" ? null : s.paymentTermsDays === 0 ? "Paiement à réception" : `Paiement à ${s.paymentTermsDays} jours`,
    vatOnDebits: s.vatOnDebits,
  });
}

// ─── Réponse au devis ─────────────────────────────────────────────────────

export type SignaturePayload = {
  signerName: string;
  image: Buffer | null;
  attestation: boolean;
  via: "sur_place" | "lien" | "papier";
  ip?: string | null;
  userAgent?: string | null;
};

async function recordAcceptance(tx: Tx, orgId: string, doc: DocumentRow, p: SignaturePayload) {
  if (doc.type !== "devis") throw new DocumentError("Seul un devis se signe.");
  if (doc.status !== "finalise") {
    throw new DocumentError(doc.status === "brouillon" ? "Validez le devis avant de le faire signer." : "Ce devis a déjà reçu une réponse.");
  }
  await tx.insert(documentSignatures).values({
    documentId: doc.id,
    orgId,
    signerName: p.signerName,
    via: p.via,
    image: p.image,
    attestationSigned: p.attestation,
    ip: p.ip ?? null,
    userAgent: p.userAgent?.slice(0, 300) ?? null,
  });
  await tx.update(documents).set({ status: "accepte", respondedAt: new Date() }).where(eq(documents.id, doc.id));
  // Versions : le client en a choisi une, les autres ne sont pas « refusées » mais non retenues.
  if (doc.variantGroupId) {
    const siblings = and(eq(documents.variantGroupId, doc.variantGroupId), ne(documents.id, doc.id), isNull(documents.deletedAt));
    await tx
      .update(documents)
      .set({ status: "annule", closedReason: "version_non_retenue", respondedAt: new Date() })
      .where(and(siblings, sql`${documents.status} in ('finalise', 'refuse')`));
    await tx.update(documents).set({ deletedAt: new Date() }).where(and(siblings, eq(documents.status, "brouillon")));
  }
}

export async function acceptQuote(ctx: Ctx, id: string, p: SignaturePayload): Promise<void> {
  assertCan(ctx, "devis.envoyer");
  const doc = await withTenant(ctx.orgId, async (tx) => {
    const [doc] = await tx.select().from(documents).where(and(eq(documents.id, id), isNull(documents.deletedAt))).for("update");
    if (!doc) throw new NotFoundError("Devis introuvable");
    await recordAcceptance(tx, ctx.orgId, doc, p);
    return doc;
  });
  await notifyQuoteSigned(ctx.orgId, doc, p.signerName, ctx.userId);
}

/** Prévient le bureau qu'un devis vient d'être signé. */
async function notifyQuoteSigned(orgId: string, doc: DocumentRow, signer: string, actor: string | null): Promise<void> {
  await safely(async () => {
    const db = await getDb();
    const [c] = doc.clientId ? await db.select({ name: clients.displayName }).from(clients).where(eq(clients.id, doc.clientId)) : [];
    const amount = (doc.totalTtcCents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
    await notifyOrg(orgId, {
      type: "devis_signe",
      exclude: actor,
      title: `Devis signé : ${c?.name ?? signer}`,
      body: `${doc.number ?? "Devis"} · ${amount} TTC, signé par ${signer}${doc.subject ? ` (${doc.subject})` : ""}.`,
      url: `/documents/${doc.id}`,
      dedupeKey: `devis_signe:${doc.id}`,
    });
  });
}

export async function refuseQuote(ctx: Ctx, id: string): Promise<void> {
  assertCan(ctx, "devis.envoyer");
  await withTenant(ctx.orgId, async (tx) => {
    const updated = await tx
      .update(documents)
      .set({ status: "refuse", respondedAt: new Date() })
      .where(and(eq(documents.id, id), eq(documents.type, "devis"), eq(documents.status, "finalise")))
      .returning({ id: documents.id });
    if (updated.length === 0) throw new DocumentError("Seul un devis validé et sans réponse peut être marqué refusé.");
  });
}

/** Classe un devis sans suite : ni signé ni refusé, il sort du pipeline et des taux de conversion. */
export async function cancelQuote(ctx: Ctx, id: string): Promise<void> {
  assertCan(ctx, "devis.envoyer");
  await withTenant(ctx.orgId, async (tx) => {
    const updated = await tx
      .update(documents)
      .set({ status: "annule", closedReason: "annule", followUpOn: null })
      .where(and(eq(documents.id, id), eq(documents.type, "devis"), sql`${documents.status} in ('finalise', 'refuse')`, isNull(documents.deletedAt)))
      .returning({ id: documents.id });
    if (updated.length === 0) throw new DocumentError("Seul un devis validé, en attente ou refusé, peut être annulé.");
  });
}

/** Remet un devis refusé ou annulé « en attente de réponse » (le client a changé d'avis, erreur de clic…). */
export async function reopenQuote(ctx: Ctx, id: string): Promise<void> {
  assertCan(ctx, "devis.envoyer");
  await withTenant(ctx.orgId, async (tx) => {
    const doc = await lockedDoc(tx, id);
    if (doc.type !== "devis" || (doc.status !== "refuse" && doc.status !== "annule")) {
      throw new DocumentError("Seul un devis refusé ou annulé peut être rouvert.");
    }
    if (doc.variantGroupId) {
      const [signed] = await tx
        .select({ number: documents.number })
        .from(documents)
        .where(and(eq(documents.variantGroupId, doc.variantGroupId), eq(documents.status, "accepte"), isNull(documents.deletedAt)));
      if (signed) throw new DocumentError(`Le client a déjà signé une autre version (${signed.number}). Rouvrez plutôt celle-ci si besoin.`);
    }
    await tx.update(documents).set({ status: "finalise", closedReason: null, respondedAt: null }).where(eq(documents.id, id));
  });
}

/**
 * Nouvelle version d'un devis (autre marque, autre gamme…) : copie en brouillon, dans le même
 * groupe. Toutes les versions comptent pour une seule affaire ; à la signature de l'une, les
 * autres passent « version non retenue ».
 */
export async function createQuoteVersion(ctx: Ctx, id: string): Promise<{ id: string }> {
  assertDocRight(ctx, "devis", "modifier");
  return withTenant(ctx.orgId, async (tx) => {
    const src = await lockedDoc(tx, id);
    if (src.type !== "devis") throw new DocumentError("Seul un devis peut avoir des versions.");
    if (src.importedAt) throw new DocumentError("Un devis repris d'un autre logiciel ne se décline pas.");
    const group = src.variantGroupId ?? src.id;
    const [signed] = await tx
      .select({ number: documents.number })
      .from(documents)
      .where(and(or(eq(documents.variantGroupId, group), eq(documents.id, group)), eq(documents.status, "accepte"), isNull(documents.deletedAt)));
    if (signed) throw new DocumentError(`Le client a déjà signé ${signed.number} : créez plutôt un nouveau devis.`);
    if (!src.variantGroupId) await tx.update(documents).set({ variantGroupId: group }).where(eq(documents.id, src.id));
    const bundle = await loadBundle(tx, ctx.orgId);
    const today = localDate(bundle.org.timezone);
    const newId = await newDraftFrom(tx, ctx, src, "devis", {
      validUntil: addDays(today, bundle.settings.quoteValidityDays),
      workDuration: src.workDuration,
      workStartDate: src.workStartDate,
      publicNotes: src.publicNotes,
      variantGroupId: group,
    });
    await copyLines(tx, ctx.orgId, id, newId, { withDeductions: false });
    await copyOptions(tx, ctx.orgId, id, newId, () => true);
    await recompute(tx, ctx.orgId, newId);
    return { id: newId };
  });
}

export type QuoteVersion = {
  id: string;
  number: string | null;
  label: string | null;
  status: DocStatus;
  closedReason: string | null;
  totalHtCents: number;
  totalTtcCents: number;
  validUntil: string | null;
};

/** Les versions d'un devis, dans l'ordre de création (vide s'il n'en a pas). */
export async function getQuoteVersions(ctx: Ctx, id: string): Promise<QuoteVersion[]> {
  assertCan(ctx, "devis.voir");
  return withTenant(ctx.orgId, async (tx) => {
    const [doc] = await tx.select({ group: documents.variantGroupId }).from(documents).where(eq(documents.id, id));
    if (!doc?.group) return [];
    return tx
      .select({
        id: documents.id,
        number: documents.number,
        label: documents.variantLabel,
        status: documents.status,
        closedReason: documents.closedReason,
        totalHtCents: documents.totalHtCents,
        totalTtcCents: documents.totalTtcCents,
        validUntil: documents.validUntil,
      })
      .from(documents)
      .where(and(eq(documents.variantGroupId, doc.group), isNull(documents.deletedAt)))
      .orderBy(documents.createdAt);
  });
}

/** Nom d'une version (modifiable même après validation : c'est un repère, il ne change aucun montant). */
export async function setVariantLabel(ctx: Ctx, id: string, label: string): Promise<void> {
  assertDocRight(ctx, "devis", "modifier");
  const value = label.trim().slice(0, 60) || null;
  await withTenant(ctx.orgId, async (tx) => {
    const updated = await tx
      .update(documents)
      .set({ variantLabel: value })
      .where(and(eq(documents.id, id), eq(documents.type, "devis"), isNull(documents.deletedAt)))
      .returning({ id: documents.id });
    if (updated.length === 0) throw new NotFoundError("Devis introuvable");
  });
}

// ─── Lien client (consultation et signature) ──────────────────────────────

const SHARE_DAYS = 90;

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** Crée (ou renouvelle) le lien envoyé au client. Le lien lui-même n'est jamais stocké. */
export async function createShareLink(ctx: Ctx, id: string): Promise<{ token: string }> {
  return withTenant(ctx.orgId, async (tx) => {
    const [doc] = await tx.select().from(documents).where(and(eq(documents.id, id), isNull(documents.deletedAt)));
    if (!doc) throw new NotFoundError("Document introuvable");
    assertDocRight(ctx, doc.type as DocKind, "valider");
    if (doc.status === "brouillon") throw new DocumentError("Validez le document avant de l'envoyer.");
    if (doc.importedAt) throw new DocumentError(`Document repris de ${doc.importSource ?? "l'ancien logiciel"} : envoyez-le depuis ce logiciel, son PDF officiel s'y trouve.`);
    const token = randomBytes(24).toString("base64url");
    await tx
      .update(documents)
      .set({ shareTokenHash: hashToken(token), shareExpiresAt: new Date(Date.now() + SHARE_DAYS * 86_400_000) })
      .where(eq(documents.id, id));
    return { token };
  });
}

async function resolveShare(token: string): Promise<{ orgId: string; id: string } | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const db = await getDb();
  const [row] = await db
    .select({ orgId: documents.orgId, id: documents.id, expires: documents.shareExpiresAt })
    .from(documents)
    .where(and(eq(documents.shareTokenHash, hashToken(token)), isNull(documents.deletedAt)));
  if (!row || !row.expires || row.expires < new Date()) return null;
  return { orgId: row.orgId, id: row.id };
}

export type SharedDocument = {
  type: DocKind;
  status: DocumentRow["status"];
  number: string;
  companyName: string;
  clientName: string;
  totalTtcCents: number;
  totalHtCents: number;
  validUntil: string | null;
  dueDate: string | null;
  expired: boolean;
  needsAttestation: boolean;
  attestationText: string | null;
  balanceCents: number;
  bank: string | null;
  timezone: string;
  signature: { name: string; signedAt: Date } | null;
  lines: { designation: string; section: boolean; quantity: string; totalHtCents: number }[];
};

export async function getSharedDocument(token: string): Promise<SharedDocument | null> {
  const ref = await resolveShare(token);
  if (!ref) return null;
  return withTenant(ref.orgId, async (tx) => {
    const [doc] = await tx.select().from(documents).where(eq(documents.id, ref.id));
    if (!doc || doc.status === "brouillon" || !doc.snapshot) return null;
    const snap = (doc.snapshot as StoredSnapshot).data;
    const [sig] = await tx
      .select({ name: documentSignatures.signerName, signedAt: documentSignatures.signedAt })
      .from(documentSignatures)
      .where(eq(documentSignatures.documentId, doc.id));
    const today = await orgToday(tx, ref.orgId);
    const lines = await tx.select().from(documentLines).where(eq(documentLines.documentId, doc.id)).orderBy(asc(documentLines.position));
    return {
      type: doc.type as DocKind,
      status: doc.status,
      number: doc.number!,
      companyName: snap.company.name,
      clientName: snap.client.name,
      totalTtcCents: doc.totalTtcCents,
      totalHtCents: doc.totalHtCents,
      validUntil: doc.validUntil,
      dueDate: doc.dueDate,
      expired: doc.type === "devis" && !!doc.validUntil && doc.validUntil < today,
      needsAttestation: !!snap.attestation,
      attestationText: snap.attestation,
      balanceCents: balanceDue(doc),
      bank: snap.bank,
      timezone: (await tx.execute(sql`select timezone from organizations where id = ${ref.orgId}`) as unknown as { rows: { timezone: string }[] }).rows[0]?.timezone ?? "Europe/Paris",
      signature: sig ?? null,
      lines: lines.map((l) => ({
        designation: l.designation,
        section: l.kind === "section",
        quantity: `${(l.quantityX1000 / 1000).toLocaleString("fr-FR")} ${l.unit}`,
        totalHtCents: l.totalHtCents,
      })),
    };
  });
}

/** Signature du devis par le client depuis le lien reçu. */
export async function signShared(token: string, p: Omit<SignaturePayload, "via">): Promise<void> {
  const ref = await resolveShare(token);
  if (!ref) throw new NotFoundError("Lien invalide ou expiré");
  await withTenant(ref.orgId, async (tx) => {
    const [doc] = await tx.select().from(documents).where(eq(documents.id, ref.id)).for("update");
    if (!doc) throw new NotFoundError("Devis introuvable");
    const today = await orgToday(tx, ref.orgId);
    if (doc.validUntil && doc.validUntil < today) throw new DocumentError("Ce devis a expiré : demandez une nouvelle version à l'entreprise.");
    await recordAcceptance(tx, ref.orgId, doc, { ...p, via: "lien" });
    return doc;
  }).then((doc) => notifyQuoteSigned(ref.orgId, doc, p.signerName, null));
}

export async function sharedPdf(token: string): Promise<{ pdf: Buffer; filename: string } | null> {
  const ref = await resolveShare(token);
  if (!ref) return null;
  return renderPdfFor(ref.orgId, ref.id);
}

// ─── Enchaînements : acompte, facture, avoir, duplication ─────────────────

async function copyLines(tx: Tx, orgId: string, fromId: string, toId: string, opts: { withDeductions: boolean }) {
  const lines = await tx.select().from(documentLines).where(eq(documentLines.documentId, fromId)).orderBy(asc(documentLines.position));
  // Les lignes de remise sont recréées par recompute() à partir des options copiées.
  const kept = lines.filter((l) => l.kind !== "remise" && (opts.withDeductions || l.kind !== "deduction"));
  if (kept.length) {
    await tx.insert(documentLines).values(
      kept.map((l, position) => ({
        orgId,
        documentId: toId,
        position,
        kind: l.kind,
        itemId: l.itemId,
        itemKind: l.itemKind,
        designation: l.designation,
        description: l.description,
        quantityX1000: l.quantityX1000,
        unit: l.unit,
        unitPriceCents: l.unitPriceCents,
        discountBp: l.discountBp,
        taxRateId: l.taxRateId,
        taxRateBp: l.taxRateBp,
        unitCostCents: l.unitCostCents,
        totalHtCents: l.totalHtCents,
        deductedDocumentId: l.deductedDocumentId,
      })),
    );
  }
  return kept;
}

async function newDraftFrom(tx: Tx, ctx: Ctx, src: DocumentRow, type: DocKind, extra: Partial<typeof documents.$inferInsert> = {}) {
  const id = crypto.randomUUID();
  await tx.insert(documents).values({
    id,
    orgId: ctx.orgId,
    type,
    clientId: src.clientId,
    siteId: src.siteId,
    subject: src.subject,
    purchaseOrderRef: src.purchaseOrderRef,
    createdBy: ctx.userId,
    ...extra,
  });
  return id;
}

async function lockedDoc(tx: Tx, id: string) {
  const [doc] = await tx.select().from(documents).where(and(eq(documents.id, id), isNull(documents.deletedAt))).for("update");
  if (!doc) throw new NotFoundError("Document introuvable");
  return doc;
}

/** Facture d'acompte : un pourcentage du devis, ventilé par taux de TVA. */
export async function createDeposit(ctx: Ctx, quoteId: string, percent: number): Promise<{ id: string }> {
  assertCan(ctx, "factures.emettre");
  if (!Number.isInteger(percent) || percent < 1 || percent > 100) throw new DocumentError("Pourcentage d'acompte entre 1 et 100.");
  return withTenant(ctx.orgId, async (tx) => {
    const quote = await lockedDoc(tx, quoteId);
    if (quote.type !== "devis" || quote.status !== "accepte") throw new DocumentError("L'acompte se fait sur un devis accepté.");
    const lines = await tx.select().from(documentLines).where(eq(documentLines.documentId, quoteId));
    const byRate = new Map<string, { taxRateId: string | null; taxRateBp: number; base: number }>();
    for (const l of lines.filter((x) => x.kind === "article" || x.kind === "remise")) {
      const key = `${l.taxRateId}-${l.taxRateBp}`;
      const g = byRate.get(key) ?? { taxRateId: l.taxRateId, taxRateBp: l.taxRateBp, base: 0 };
      g.base += l.totalHtCents;
      byRate.set(key, g);
    }
    const id = await newDraftFrom(tx, ctx, quote, "acompte", { sourceId: quote.id, depositPercent: percent, serviceDate: null });
    const groups = [...byRate.values()];
    await tx.insert(documentLines).values(
      groups.map((g, position) => {
        const amount = Math.round((g.base * percent) / 100);
        return {
          orgId: ctx.orgId,
          documentId: id,
          position,
          kind: "article" as const,
          itemKind: "prestation" as const,
          designation:
            groups.length > 1
              ? `Acompte de ${percent} % sur le devis n° ${quote.number} (part à ${formatRate(g.taxRateBp)})`
              : `Acompte de ${percent} % sur le devis n° ${quote.number}`,
          quantityX1000: 1000,
          unit: "forfait",
          unitPriceCents: amount,
          taxRateId: g.taxRateId,
          taxRateBp: g.taxRateBp,
          totalHtCents: amount,
        };
      }),
    );
    await recompute(tx, ctx.orgId, id);
    return { id };
  });
}

/**
 * Facture d'acompte d'un montant TTC reçu (encaissement depuis la trésorerie) : obligatoire dès
 * qu'un acompte est versé. Ventilée par taux de TVA au prorata du devis, au centime près.
 */
export async function createDepositForAmount(ctx: Ctx, quoteId: string, ttcCents: number): Promise<{ id: string }> {
  assertCan(ctx, "factures.emettre");
  if (!Number.isInteger(ttcCents) || ttcCents <= 0) throw new DocumentError("Montant d'acompte invalide.");
  return withTenant(ctx.orgId, async (tx) => {
    const quote = await lockedDoc(tx, quoteId);
    if (quote.type !== "devis" || quote.status !== "accepte") throw new DocumentError("L'acompte se fait sur un devis signé.");
    const remaining = await quoteLeftToInvoice(tx, quote);
    if (ttcCents > remaining) throw new DocumentError(`L'acompte dépasse ce qui reste à facturer sur ce devis (${formatEurosPlain(remaining)}).`);
    const lines = await tx.select().from(documentLines).where(eq(documentLines.documentId, quoteId));
    const byRate = new Map<string, { taxRateId: string | null; rateBp: number; baseCents: number }>();
    for (const l of lines.filter((x) => x.kind === "article" || x.kind === "remise")) {
      const key = `${l.taxRateId}-${l.taxRateBp}`;
      const g = byRate.get(key) ?? { taxRateId: l.taxRateId, rateBp: l.taxRateBp, baseCents: 0 };
      g.baseCents += l.totalHtCents;
      byRate.set(key, g);
    }
    const groups = [...byRate.values()].filter((g) => g.baseCents > 0);
    const split = splitDepositTtc(groups, ttcCents);
    if (!split) throw new DocumentError("Ce montant ne se répartit pas au centime entre les taux de TVA du devis : ajustez-le d'un centime.");
    const id = await newDraftFrom(tx, ctx, quote, "acompte", { sourceId: quote.id, serviceDate: null });
    await tx.insert(documentLines).values(
      groups.map((g, position) => ({
        orgId: ctx.orgId,
        documentId: id,
        position,
        kind: "article" as const,
        itemKind: "prestation" as const,
        designation: groups.length > 1 ? `Acompte sur le devis n° ${quote.number} (part à ${formatRate(g.rateBp)})` : `Acompte sur le devis n° ${quote.number}`,
        quantityX1000: 1000,
        unit: "forfait" as const,
        unitPriceCents: split[position],
        taxRateId: g.taxRateId,
        taxRateBp: g.rateBp,
        totalHtCents: split[position],
      })),
    );
    await recompute(tx, ctx.orgId, id);
    return { id };
  });
}

/** Reste à facturer sur un devis : son TTC moins les acomptes déjà émis (hors avoirs). */
async function quoteLeftToInvoice(tx: Tx, quote: DocumentRow): Promise<number> {
  const [r] = await tx
    .select({ billed: sql<number>`coalesce(sum(${documents.totalTtcCents} - ${documents.creditedCents}), 0)::int` })
    .from(documents)
    .where(and(eq(documents.sourceId, quote.id), eq(documents.type, "acompte"), ne(documents.status, "brouillon"), isNull(documents.deletedAt)));
  return Math.max(0, quote.totalTtcCents - (r?.billed ?? 0));
}

export type OpenReceivable = {
  id: string;
  type: "facture" | "acompte";
  number: string;
  issueDate: string | null;
  dueDate: string | null;
  balanceCents: number;
};
export type SignedQuote = { id: string; number: string; subject: string | null; totalTtcCents: number; leftCents: number };

/** Ce qu'un client peut régler : ses factures non soldées, et ses devis signés pas encore facturés (acompte). */
export async function clientReceivables(ctx: Ctx, clientId: string): Promise<{ invoices: OpenReceivable[]; quotes: SignedQuote[] }> {
  assertCan(ctx, "factures.emettre");
  return withTenant(ctx.orgId, async (tx) => {
    const docs = await tx
      .select()
      .from(documents)
      .where(and(eq(documents.clientId, clientId), isNull(documents.deletedAt), ne(documents.status, "brouillon")))
      .orderBy(asc(documents.issueDate));
    const invoices = docs
      .filter((d) => d.type === "facture" || d.type === "acompte")
      .map((d) => ({ id: d.id, type: d.type as "facture" | "acompte", number: d.number!, issueDate: d.issueDate, dueDate: d.dueDate, balanceCents: balanceDue(d) }))
      .filter((d) => d.balanceCents > 0);
    const finalBilled = new Set(docs.filter((d) => d.type === "facture" && d.sourceId).map((d) => d.sourceId!));
    const quotes: SignedQuote[] = [];
    for (const q of docs.filter((d) => d.type === "devis" && d.status === "accepte" && !d.importedInvoiced && !finalBilled.has(d.id))) {
      const left = await quoteLeftToInvoice(tx, q);
      if (left > 0) quotes.push({ id: q.id, number: q.number!, subject: q.subject, totalTtcCents: q.totalTtcCents, leftCents: left });
    }
    return { invoices, quotes };
  });
}

/** Facture finale d'un devis : reprend ses lignes et déduit les acomptes déjà facturés. */
export async function createInvoiceFromQuote(ctx: Ctx, quoteId: string): Promise<{ id: string }> {
  assertCan(ctx, "factures.emettre");
  return withTenant(ctx.orgId, async (tx) => {
    const quote = await lockedDoc(tx, quoteId);
    if (quote.type !== "devis" || (quote.status !== "accepte" && quote.status !== "finalise")) {
      throw new DocumentError("Seul un devis validé peut être facturé.");
    }
    if (quote.importedInvoiced) throw new DocumentError(`Ce devis a déjà été facturé dans ${quote.importSource ?? "l'ancien logiciel"}.`);
    const [existing] = await tx
      .select({ id: documents.id })
      .from(documents)
      .where(and(eq(documents.sourceId, quoteId), eq(documents.type, "facture"), isNull(documents.deletedAt)));
    if (existing) return existing;

    const id = await newDraftFrom(tx, ctx, quote, "facture", { sourceId: quote.id });
    const copied = await copyLines(tx, ctx.orgId, quoteId, id, { withDeductions: false });
    // Remise, prorata, primes et mentions suivent ; l'acompte demandé a déjà donné lieu à ses factures.
    await copyOptions(tx, ctx.orgId, quoteId, id, (o) => o.kind !== "acompte");
    const deposits = await tx
      .select()
      .from(documents)
      .where(and(eq(documents.sourceId, quoteId), eq(documents.type, "acompte"), ne(documents.status, "brouillon"), isNull(documents.deletedAt)))
      .orderBy(asc(documents.issueDate));
    let position = copied.length;
    for (const dep of deposits) {
      const depLines = await tx.select().from(documentLines).where(and(eq(documentLines.documentId, dep.id), eq(documentLines.kind, "article")));
      // Part non annulée par un avoir
      const ratio = dep.totalTtcCents > 0 ? (dep.totalTtcCents - dep.creditedCents) / dep.totalTtcCents : 0;
      if (ratio <= 0) continue;
      for (const l of depLines) {
        const amount = -Math.round(l.totalHtCents * ratio);
        await tx.insert(documentLines).values({
          orgId: ctx.orgId,
          documentId: id,
          position: position++,
          kind: "deduction",
          designation: `Acompte facturé n° ${dep.number} du ${formatIsoDate(dep.issueDate, "medium")}${depLines.length > 1 ? ` (TVA ${formatRate(l.taxRateBp)})` : ""}`,
          quantityX1000: 1000,
          unit: "forfait",
          unitPriceCents: amount,
          taxRateId: l.taxRateId,
          taxRateBp: l.taxRateBp,
          totalHtCents: amount,
          deductedDocumentId: dep.id,
        });
      }
    }
    await recompute(tx, ctx.orgId, id);
    return { id };
  });
}

/** Avoir sur une facture émise : reprend toutes ses lignes (modifiables pour un avoir partiel). */
export async function createCreditNote(ctx: Ctx, invoiceId: string): Promise<{ id: string }> {
  assertCan(ctx, "factures.emettre");
  return withTenant(ctx.orgId, async (tx) => {
    const inv = await lockedDoc(tx, invoiceId);
    if ((inv.type !== "facture" && inv.type !== "acompte") || inv.status === "brouillon") {
      throw new DocumentError("Un avoir se fait sur une facture émise.");
    }
    if (inv.creditedCents >= inv.totalTtcCents) throw new DocumentError("Cette facture est déjà entièrement annulée par avoir.");
    const id = await newDraftFrom(tx, ctx, inv, "avoir", { sourceId: inv.id, subject: `Avoir sur la facture n° ${inv.number}` });
    await copyLines(tx, ctx.orgId, invoiceId, id, { withDeductions: true });
    // Un avoir annule la vente : seules les remises (avant TVA) le concernent.
    await copyOptions(tx, ctx.orgId, invoiceId, id, (o) => o.effect === "avant_tva");
    await recompute(tx, ctx.orgId, id);
    return { id };
  });
}

/** Nouvelle version d'un devis (ou d'une facture) en brouillon, avec les mêmes lignes. */
export async function duplicateDocument(ctx: Ctx, id: string): Promise<{ id: string }> {
  return withTenant(ctx.orgId, async (tx) => {
    const [src] = await tx.select().from(documents).where(and(eq(documents.id, id), isNull(documents.deletedAt)));
    if (!src) throw new NotFoundError("Document introuvable");
    if (src.type !== "devis" && src.type !== "facture") throw new DocumentError("Seuls les devis et factures se dupliquent.");
    assertDocRight(ctx, src.type as DocKind, "modifier");
    const bundle = await loadBundle(tx, ctx.orgId);
    const today = localDate(bundle.org.timezone);
    const newId = await newDraftFrom(tx, ctx, src, src.type as DocKind, {
      validUntil: src.type === "devis" ? addDays(today, bundle.settings.quoteValidityDays) : null,
      workDuration: src.workDuration,
      publicNotes: src.publicNotes,
    });
    await copyLines(tx, ctx.orgId, id, newId, { withDeductions: false });
    await copyOptions(tx, ctx.orgId, id, newId, () => true);
    await recompute(tx, ctx.orgId, newId);
    return { id: newId };
  });
}

// ─── Règlements ───────────────────────────────────────────────────────────

export async function addPayment(ctx: Ctx, input: PaymentRecordInput): Promise<void> {
  assertCan(ctx, "factures.emettre");
  await withTenant(ctx.orgId, async (tx) => {
    const doc = await lockedDoc(tx, input.documentId);
    if ((doc.type !== "facture" && doc.type !== "acompte") || doc.status === "brouillon") {
      throw new DocumentError("Un règlement s'enregistre sur une facture émise.");
    }
    const due = balanceDue(doc);
    if (input.amount > due) throw new DocumentError(`Le montant dépasse le reste à payer (${formatEurosPlain(due)}).`);
    const primeLeft = doc.primeCents - doc.primePaidCents;
    if (input.method === "prime" && input.amount > primeLeft) {
      throw new DocumentError(primeLeft > 0 ? `Le versement dépasse la prime attendue (${formatEurosPlain(primeLeft)}).` : "Aucune prime n'est attendue sur cette facture.");
    }
    await tx.insert(documentPayments).values({
      orgId: ctx.orgId,
      documentId: doc.id,
      paidOn: input.paidOn,
      amountCents: input.amount,
      method: input.method,
      reference: input.reference,
      createdBy: ctx.userId,
    });
    await tx
      .update(documents)
      .set({ paidCents: doc.paidCents + input.amount, primePaidCents: doc.primePaidCents + (input.method === "prime" ? input.amount : 0) })
      .where(eq(documents.id, doc.id));
  });
}

/**
 * Annule un règlement saisi par erreur (chèque rejeté, mauvaise facture…). Rien n'est effacé :
 * le règlement reste visible, barré, avec la date, l'auteur et le motif ; la comptabilité passe
 * l'écriture inverse à la date d'annulation.
 */
export async function cancelPayment(ctx: Ctx, paymentId: string, reason: string): Promise<{ documentId: string }> {
  assertCan(ctx, "factures.emettre");
  const why = reason.trim().slice(0, 300);
  if (!why) throw new DocumentError("Indiquez le motif de l'annulation.");
  return withTenant(ctx.orgId, async (tx) => {
    const [p] = await tx.select().from(documentPayments).where(eq(documentPayments.id, paymentId)).for("update");
    if (!p) throw new NotFoundError("Règlement introuvable");
    if (p.cancelledAt) throw new DocumentError("Ce règlement est déjà annulé.");
    const doc = await lockedDoc(tx, p.documentId);
    const tzRows = (await tx.execute(sql`select timezone from organizations where id = ${ctx.orgId}`)) as unknown as { rows: { timezone: string }[] };
    const now = new Date();
    await tx
      .update(documentPayments)
      .set({ cancelledAt: now, cancelledOn: localDate(tzRows.rows[0]?.timezone ?? "Europe/Paris", now), cancelledBy: ctx.userId, cancelReason: why })
      .where(eq(documentPayments.id, paymentId));
    await tx
      .update(documents)
      .set({
        paidCents: Math.max(0, doc.paidCents - p.amountCents),
        primePaidCents: p.method === "prime" ? Math.max(0, doc.primePaidCents - p.amountCents) : doc.primePaidCents,
      })
      .where(eq(documents.id, doc.id));
    return { documentId: doc.id };
  });
}

// ─── PDF et XML ───────────────────────────────────────────────────────────

async function renderPdfFor(orgId: string, id: string): Promise<{ pdf: Buffer; filename: string } | null> {
  const loaded = await withTenant(orgId, async (tx) => {
    const [doc] = await tx.select().from(documents).where(and(eq(documents.id, id), isNull(documents.deletedAt)));
    if (!doc) return null;
    if (doc.importedAt) {
      throw new DocumentError(`Document repris de ${doc.importSource ?? "l'ancien logiciel"} : son PDF officiel se trouve dans ce logiciel.`);
    }
    if (doc.status !== "brouillon" && doc.snapshot) {
      const [sig] = await tx.select().from(documentSignatures).where(eq(documentSignatures.documentId, id));
      const tzRows = (await tx.execute(sql`select timezone from organizations where id = ${orgId}`)) as unknown as { rows: { timezone: string }[] };
      const tz = tzRows.rows[0]?.timezone ?? "Europe/Paris";
      const stored = doc.snapshot as StoredSnapshot;
      const signed: DocSignature | null = sig
        ? { name: sig.signerName, date: formatIsoDate(localDate(tz, sig.signedAt)), via: sig.via, image: sig.image ?? null, attestation: sig.attestationSigned }
        : null;
      return { doc, data: fromSnapshot(stored.data), signed, facturx: stored.facturx };
    }
    // Brouillon : aperçu construit avec les données actuelles.
    const bundle = await loadBundle(tx, orgId);
    const logo = await loadLogo(tx);
    const lines = await tx.select().from(documentLines).where(eq(documentLines.documentId, id)).orderBy(asc(documentLines.position));
    const options = await loadOptions(tx, id);
    const [client] = await tx.select().from(clients).where(eq(clients.id, doc.clientId));
    const [site] = doc.siteId ? await tx.select().from(sites).where(eq(sites.id, doc.siteId)) : [];
    const [source] = doc.sourceId ? await tx.select().from(documents).where(eq(documents.id, doc.sourceId)) : [];
    const today = localDate(bundle.org.timezone);
    const preview = {
      ...doc,
      issueDate: today,
      validUntil: doc.type === "devis" ? (doc.validUntil ?? addDays(today, bundle.settings.quoteValidityDays)) : null,
      dueDate: doc.type === "facture" || doc.type === "acompte" ? addDays(today, bundle.settings.paymentTermsDays) : null,
      serviceDate: doc.type === "devis" || doc.type === "avoir" ? null : (doc.serviceDate ?? today),
    };
    const data = buildDocData({
      bundle,
      logo,
      doc: preview,
      lines,
      options,
      client,
      site: site ?? null,
      source: source ? { type: source.type as DocKind, number: source.number } : null,
    });
    return { doc, data, signed: null, facturx: null };
  });
  if (!loaded) return null;
  let pdf = await stampIfDemo(orgId, await renderDocumentPdf(loaded.data, loaded.signed));
  if (loaded.facturx) pdf = await attachFacturX(pdf, loaded.facturx, loaded.doc.number!);
  const base = loaded.doc.number ?? `brouillon-${loaded.doc.type}`;
  return { pdf, filename: `${base}.pdf` };
}

async function attachFacturX(pdf: Buffer, xml: string, number: string): Promise<Buffer> {
  const { PDFDocument, AFRelationship } = await import("pdf-lib");
  const doc = await PDFDocument.load(pdf);
  await doc.attach(Buffer.from(xml, "utf8"), "factur-x.xml", {
    mimeType: "text/xml",
    description: `Facture électronique ${number} (Factur-X, EN 16931)`,
    afRelationship: AFRelationship.Data,
  });
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

export async function documentPdf(ctx: Ctx, id: string): Promise<{ pdf: Buffer; filename: string }> {
  await getDocumentType(ctx, id, "voir");
  const out = await renderPdfFor(ctx.orgId, id);
  if (!out) throw new NotFoundError("Document introuvable");
  return out;
}

export async function documentFacturX(ctx: Ctx, id: string): Promise<{ xml: string; filename: string }> {
  await getDocumentType(ctx, id, "voir");
  return withTenant(ctx.orgId, async (tx) => {
    const [doc] = await tx.select().from(documents).where(eq(documents.id, id));
    const xml = doc?.snapshot ? (doc.snapshot as StoredSnapshot).facturx : null;
    if (!doc || !xml) throw new NotFoundError("Pas de facture électronique pour ce document");
    return { xml, filename: `${doc.number}.xml` };
  });
}

async function getDocumentType(ctx: Ctx, id: string, action: Action): Promise<DocKind> {
  return withTenant(ctx.orgId, async (tx) => {
    const [doc] = await tx.select({ type: documents.type }).from(documents).where(and(eq(documents.id, id), isNull(documents.deletedAt)));
    if (!doc) throw new NotFoundError("Document introuvable");
    assertDocRight(ctx, doc.type as DocKind, action);
    return doc.type as DocKind;
  });
}

/** Image de la signature du client (affichage dans la fiche). */
export async function signatureImage(ctx: Ctx, id: string): Promise<Buffer | null> {
  await getDocumentType(ctx, id, "voir");
  return withTenant(ctx.orgId, async (tx) => {
    const [sig] = await tx.select({ image: documentSignatures.image }).from(documentSignatures).where(eq(documentSignatures.documentId, id));
    return sig?.image ?? null;
  });
}

// ─── Recherche pour l'éditeur ─────────────────────────────────────────────

export async function searchCatalogForDocument(ctx: Ctx, q: string) {
  assertCan(ctx, "catalogue.voir");
  const terms = normalizeSearch(q).split(" ").filter(Boolean).slice(0, 5);
  return withTenant(ctx.orgId, async (tx) => {
    const conditions = [isNull(catalogItems.deletedAt)];
    for (const t of terms) conditions.push(sql`${catalogItems.searchText} like ${`%${t}%`}`);
    const rows = await tx
      .select({
        id: catalogItems.id,
        kind: catalogItems.kind,
        name: catalogItems.name,
        description: catalogItems.description,
        brand: catalogItems.brand,
        reference: catalogItems.reference,
        unit: catalogItems.unit,
        salePriceCents: catalogItems.salePriceCents,
        purchasePriceCents: catalogItems.purchasePriceCents,
        taxRateId: catalogItems.taxRateId,
        rateActive: taxRates.active,
      })
      .from(catalogItems)
      .leftJoin(taxRates, eq(taxRates.id, catalogItems.taxRateId))
      .where(and(...conditions))
      .orderBy(asc(sql`lower(${catalogItems.name})`))
      .limit(30);
    const showCost = can(ctx, "prix.achat");
    return rows.map(({ rateActive, purchasePriceCents, ...r }) => ({
      ...r,
      purchasePriceCents: showCost ? purchasePriceCents : null,
      taxRateId: rateActive ? r.taxRateId : null,
    }));
  });
}

export async function searchClientsForDocument(ctx: Ctx, q: string) {
  assertCan(ctx, "clients.voir");
  const terms = normalizeSearch(q).split(" ").filter(Boolean).slice(0, 5);
  return withTenant(ctx.orgId, async (tx) => {
    const conditions = [isNull(clients.deletedAt)];
    for (const t of terms) conditions.push(sql`${clients.searchText} like ${`%${t}%`}`);
    const rows = await tx
      .select({ id: clients.id, name: clients.displayName, city: clients.city, type: clients.type })
      .from(clients)
      .where(and(...conditions))
      .orderBy(asc(sql`lower(${clients.displayName})`))
      .limit(15);
    const siteRows = rows.length
      ? await tx
          .select({ id: sites.id, clientId: sites.clientId, label: sites.label, city: sites.city, addressLine1: sites.addressLine1 })
          .from(sites)
          .where(and(inArray(sites.clientId, rows.map((r) => r.id)), isNull(sites.deletedAt)))
      : [];
    return rows.map((r) => ({ ...r, sites: siteRows.filter((s) => s.clientId === r.id) }));
  });
}

/** Client et sites d'un brouillon (affichage de l'éditeur). */
export async function clientForEditor(ctx: Ctx, clientId: string) {
  assertCan(ctx, "clients.voir");
  return withTenant(ctx.orgId, async (tx) => {
    const [c] = await tx
      .select({ id: clients.id, name: clients.displayName, city: clients.city, type: clients.type })
      .from(clients)
      .where(and(eq(clients.id, clientId), isNull(clients.deletedAt)));
    if (!c) return null;
    const siteRows = await tx
      .select({ id: sites.id, clientId: sites.clientId, label: sites.label, city: sites.city, addressLine1: sites.addressLine1 })
      .from(sites)
      .where(and(eq(sites.clientId, clientId), isNull(sites.deletedAt)));
    return { ...c, sites: siteRows };
  });
}
