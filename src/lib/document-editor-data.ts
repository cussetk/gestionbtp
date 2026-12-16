import "server-only";
import { centsToInput } from "@/lib/catalog";
import { formatQuantity, type DocKind } from "@/lib/documents";
import type { DocumentDetail } from "@/server/documents";
import type { EditorInitial, EditorLine, EditorOption } from "@/components/documents/document-editor";
import type { ItemKind, Unit } from "@/lib/catalog";

/** Document en base → état initial de l'éditeur. */
export function editorInitialFrom(d: DocumentDetail, sites: { id: string; label: string; city: string; addressLine1: string }[]): EditorInitial {
  const { doc, lines, client } = d;
  return {
    id: doc.id,
    client: { id: client.id, name: client.displayName, city: client.city, type: client.type, sites },
    siteId: doc.siteId,
    subject: doc.subject ?? "",
    validUntil: doc.validUntil ?? "",
    workStartDate: doc.workStartDate ?? "",
    workDuration: doc.workDuration ?? "",
    serviceDate: doc.serviceDate ?? "",
    purchaseOrderRef: doc.purchaseOrderRef ?? "",
    publicNotes: doc.publicNotes ?? "",
    internalNotes: doc.internalNotes ?? "",
    lines: lines
      .filter((l) => l.kind === "article" || l.kind === "section")
      .map(
        (l): EditorLine => ({
          key: l.id,
          kind: l.kind as "article" | "section",
          itemId: l.itemId,
          itemKind: l.itemKind as ItemKind | null,
          designation: l.designation,
          description: l.description ?? "",
          qty: formatQuantity(l.quantityX1000),
          unit: l.unit as Unit,
          price: centsToInput(l.unitPriceCents),
          discount: l.discountBp ? String(l.discountBp / 100).replace(".", ",") : "",
          taxRateId: l.taxRateId,
          cost: centsToInput(l.unitCostCents),
        }),
      ),
    deductions: lines.filter((l) => l.kind === "deduction").map((l) => ({ designation: l.designation, totalHtCents: l.totalHtCents, taxRateBp: l.taxRateBp })),
    options: d.options.map(
      (o): EditorOption => ({
        key: o.id,
        kind: o.kind,
        effect: o.effect,
        label: o.label,
        mode: o.percentBp != null ? "percent" : o.amountCents != null ? "amount" : "none",
        value: o.percentBp != null ? String(o.percentBp / 100).replace(".", ",") : o.amountCents != null ? centsToInput(o.amountCents) : "",
        primeTypeId: o.primeTypeId,
        treatment: o.treatment,
        payer: o.payer,
        mentions: o.mentions ?? "",
      }),
    ),
  };
}

export function emptyInitial(id: string, client: EditorInitial["client"], type: DocKind): EditorInitial {
  void type;
  return {
    id,
    client,
    siteId: client?.sites.length === 1 ? client.sites[0].id : null,
    subject: "",
    validUntil: "",
    workStartDate: "",
    workDuration: "",
    serviceDate: "",
    purchaseOrderRef: "",
    publicNotes: "",
    internalNotes: "",
    lines: [],
    deductions: [],
    options: [],
  };
}
