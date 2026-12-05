import { requireActiveSession, toCtx } from "@/lib/session";
import { can } from "@/lib/permissions";
import { localDate } from "@/lib/dates";
import { parsePeriod, toCsv } from "@/lib/accounting";
import { PAYMENT_METHOD_LABELS, PURCHASE_CATEGORIES } from "@/lib/constants";
import { accountingSettingsFor, exportEntries, exportFec } from "@/server/accounting";

const amount = (c: number) => c;

/** Fichiers pour le comptable : FEC de l'exercice, ou CSV (ventes, achats, règlements, écritures) de la période. */
export async function GET(req: Request) {
  const session = await requireActiveSession();
  if (!can(session, "compta.acces")) return new Response("Accès réservé à l'espace comptable", { status: 403 });
  const ctx = toCtx(session);
  const url = new URL(req.url);
  const type = url.searchParams.get("type") ?? "";
  const today = localDate(session.orgTimezone);
  const settings = await accountingSettingsFor(ctx);
  const period = parsePeriod(url.searchParams.get("periode") ?? undefined, settings.fiscalYearStartMonth, today);
  const file = (content: string, name: string, mime: string) =>
    new Response(content, { headers: { "content-type": `${mime}; charset=utf-8`, "content-disposition": `attachment; filename="${name}"`, "cache-control": "private, no-store" } });

  if (type === "fec") {
    const fec = await exportFec(ctx, period.from);
    return file(fec.content, fec.filename, "text/plain");
  }
  const data = await exportEntries(ctx, period);
  const suffix = `${period.from}_${period.to}`;
  if (type === "ventes") {
    const rows = data.salesDocs.map((d) => {
      const sign = d.type === "avoir" ? -1 : 1;
      return [d.issueDate, d.number, d.type, d.client.code, d.client.name, amount(sign * d.totalHtCents), amount(sign * d.totalTaxCents), amount(sign * d.totalTtcCents)];
    });
    return file(toCsv(["Date", "Numéro", "Type", "Code client", "Client", "Total HT", "TVA", "Total TTC"], rows), `ventes_${suffix}.csv`, "text/csv");
  }
  if (type === "achats") {
    const rows = data.purchases.map((p) => [p.invoiceDate, p.supplierNumber, data.supplier.get(p.supplierId)!.code, data.supplier.get(p.supplierId)!.name, PURCHASE_CATEGORIES[p.category as keyof typeof PURCHASE_CATEGORIES], amount(p.totalHtCents), amount(p.totalTaxCents), amount(p.totalTtcCents), p.paidOn ?? ""]);
    return file(toCsv(["Date", "N° facture", "Code fournisseur", "Fournisseur", "Catégorie", "Total HT", "TVA", "Total TTC", "Payée le"], rows), `achats_${suffix}.csv`, "text/csv");
  }
  if (type === "reglements") {
    const rows = [
      ...data.payments.map((p) => [p.paidOn, "Encaissement", data.client.get(p.clientId)!.name, p.number ?? "", PAYMENT_METHOD_LABELS[p.method as keyof typeof PAYMENT_METHOD_LABELS] ?? p.method, p.reference ?? "", amount(p.amountCents), p.bankCheckedOn ?? "", p.cancelledOn ? `Annulé le ${p.cancelledOn} : ${p.cancelReason ?? ""}` : ""]),
      ...data.paidPurchases.map((p) => [p.paidOn!, "Paiement fournisseur", data.supplier.get(p.supplierId)!.name, p.supplierNumber, p.paymentMethod ? PAYMENT_METHOD_LABELS[p.paymentMethod] : "", "", amount(-p.totalTtcCents), p.bankCheckedOn ?? "", ""]),
    ].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    return file(toCsv(["Date", "Sens", "Tiers", "Pièce", "Mode", "Référence", "Montant", "Pointé le", "Annulation"], rows), `reglements_${suffix}.csv`, "text/csv");
  }
  if (type === "ecritures") {
    const rows = data.entries
      .sort((a, b) => a.date.localeCompare(b.date))
      .flatMap((e) => e.lines.map((l) => [settings.journals[e.journal].code, e.date, e.piece, l.account, l.accountLabel, l.auxNum ?? "", l.auxLabel ?? "", e.label, amount(l.debit), amount(l.credit), l.letter ?? ""]));
    return file(toCsv(["Journal", "Date", "Pièce", "Compte", "Libellé du compte", "Compte auxiliaire", "Tiers", "Libellé", "Débit", "Crédit", "Lettrage"], rows), `ecritures_${suffix}.csv`, "text/csv");
  }
  return new Response("Export inconnu", { status: 400 });
}
