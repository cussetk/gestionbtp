/**
 * Construction des données imprimées d'un devis ou d'une facture à partir de la base.
 * À la validation, le résultat est figé (instantané) : le PDF est ensuite toujours identique,
 * même si les réglages, le client ou le catalogue changent.
 */
import "server-only";
import { createHash } from "node:crypto";
import { formatIban } from "@/lib/company";
import { formatIsoDate } from "@/lib/dates";
import { DOC_LABELS, operationNature, type DocKind } from "@/lib/documents";
import { unitShort } from "@/lib/catalog";
import { companyAddress, identityLine, insuranceLine, paymentMentions, type MentionsInput } from "@/lib/legal-mentions";
import { REDUCED_RATE_ATTESTATION } from "@/lib/tax";
import { formatPhone } from "@/lib/text";
import { formatEuros } from "@/lib/company";
import { formatRate } from "@/lib/tax";
import type { Client, DocumentLineRow, DocumentOptionRow, DocumentRow, Site } from "@/db/schema";
import type { SettingsBundle } from "../settings";
import type { DocData, DocLine } from "./document";

export type LogoInput = { data: Buffer; mime: string; width: number; height: number } | null;

export type BuildInput = {
  bundle: SettingsBundle;
  logo: LogoInput;
  doc: DocumentRow;
  lines: DocumentLineRow[];
  /** Options de fin de document (remise, prorata, acompte, primes, autres). */
  options?: DocumentOptionRow[];
  client: Client;
  site: Site | null;
  /** Document d'origine (devis d'une facture, facture d'un avoir). */
  source: { type: DocKind; number: string | null; attestationSigned?: boolean; signedAt?: string | null } | null;
};

function clientBlock(c: Client): DocData["client"] {
  const lines: string[] = [];
  if (c.type === "professionnel") {
    const contact = [c.firstName, c.lastName].filter(Boolean).join(" ");
    if (contact) lines.push(`À l'attention de ${contact}`);
  }
  if (c.addressLine1) lines.push(c.addressLine1);
  if (c.addressLine2) lines.push(c.addressLine2);
  const city = [c.postalCode, c.city].filter(Boolean).join(" ");
  if (city) lines.push(city);
  if (c.type === "professionnel" && c.siret) lines.push(`SIREN ${c.siret.slice(0, 9).replace(/(\d{3})(\d{3})(\d{3})/, "$1 $2 $3")}`);
  return { name: c.displayName, lines };
}

function sameAddress(c: Client, s: Site) {
  return c.addressLine1 === s.addressLine1 && c.postalCode === s.postalCode && c.city === s.city;
}

export function buildDocData(input: BuildInput): DocData {
  const { bundle, logo, doc, lines, client, site, source } = input;
  const options = input.options ?? [];
  const { org, settings: s } = bundle;
  const kind = doc.type as DocKind;
  const franchise = s.vatRegime === "franchise";
  const rates = new Map(bundle.taxRates.map((r) => [r.id, r]));
  const articleLines = lines.filter((l) => l.kind !== "section");

  const docLines: DocLine[] = lines.map((l) => ({
    description: l.designation,
    details: l.description,
    quantity: l.quantityX1000 / 1000,
    unit: unitShort(l.unit),
    unitPriceCents: l.unitPriceCents,
    rateBp: l.taxRateBp,
    discountBp: l.discountBp,
    section: l.kind === "section",
    inTotals: l.kind === "remise",
  }));

  const extraDates: { label: string; value: string }[] = [];
  if (kind === "devis") {
    if (doc.validUntil) extraDates.push({ label: "Valable jusqu'au", value: formatIsoDate(doc.validUntil) });
    if (doc.workStartDate) extraDates.push({ label: "Début des travaux", value: formatIsoDate(doc.workStartDate) });
    if (doc.workDuration) extraDates.push({ label: "Durée estimée", value: doc.workDuration });
  } else {
    if (doc.serviceDate && kind !== "avoir") {
      extraDates.push({ label: kind === "acompte" ? "Date de versement" : "Date de la prestation", value: formatIsoDate(doc.serviceDate) });
    }
    if (doc.dueDate && kind !== "avoir") extraDates.push({ label: "Échéance", value: formatIsoDate(doc.dueDate) });
    if (source?.number) {
      extraDates.push({ label: kind === "avoir" ? "Facture d'origine" : "Devis", value: source.number });
    }
  }
  if (doc.purchaseOrderRef) extraDates.push({ label: "Votre commande", value: doc.purchaseOrderRef });

  const mentionsInput: MentionsInput = { org, settings: s };
  const clientIsPro = client.type === "professionnel";
  const mentions: string[] = [];
  const deposit = options.find((o) => o.kind === "acompte");
  if (kind === "devis") {
    if (deposit) {
      const what = deposit.percentBp != null ? `${formatRate(deposit.percentBp)}, soit ${formatEuros(deposit.computedCents)} TTC` : `${formatEuros(deposit.computedCents)} TTC`;
      mentions.push(`${deposit.label} : ${what}.`);
    } else if (s.depositPercent > 0) mentions.push(`Acompte de ${s.depositPercent} % à la signature du devis.`);
    mentions.push(...paymentMentions(mentionsInput, "devis", clientIsPro));
  } else if (kind === "avoir") {
    mentions.push("Avoir à déduire de la facture d'origine ou à rembourser.");
    if (franchise) mentions.push(...paymentMentions(mentionsInput, "devis", false).filter((m) => m.includes("293 B")));
  } else {
    mentions.push(...paymentMentions(mentionsInput, "facture", clientIsPro));
  }
  // Mentions propres aux taux utilisés (autoliquidation, exonération…)
  const usedRates = new Set(articleLines.map((l) => l.taxRateId).filter((v): v is string => !!v));
  for (const id of usedRates) {
    const r = rates.get(id);
    if (r?.mention && !mentions.includes(r.mention)) mentions.push(r.mention);
  }
  // Primes et options « mention » : texte enregistré, puis montant indicatif s'il y a lieu.
  for (const o of options) {
    if (o.kind === "acompte") continue;
    if (o.effect === "mention" && (o.amountCents != null || o.percentBp != null)) {
      const by = o.kind === "prime" && o.payer ? `, versée par ${o.payer} directement au client` : "";
      mentions.push(`${o.label} : ${formatEuros(o.computedCents)}${by}.`);
    }
    if (o.effect === "mention" && o.amountCents == null && o.percentBp == null && !o.mentions) mentions.push(o.label);
    for (const m of (o.mentions ?? "").split(/\n+/).map((x) => x.trim()).filter(Boolean)) if (!mentions.includes(m)) mentions.push(m);
  }
  if (kind !== "devis") {
    const nature = operationNature(articleLines.map((l) => l.itemKind));
    if (nature) mentions.push(`Nature de l'opération : ${nature.toLowerCase()}.`);
  }

  // Mention du client pour le taux réduit (remplace l'attestation CERFA depuis 2025)
  const needsAttestation = !franchise && [...usedRates].some((id) => rates.get(id)?.requiresAttestation);
  let attestation: string | null = null;
  if (needsAttestation) {
    if (kind !== "devis" && source?.type === "devis" && source.attestationSigned) {
      mentions.push(
        `Taux réduit de TVA : mention signée par le client sur le devis n° ${source.number}${source.signedAt ? ` le ${source.signedAt}` : ""}.`,
      );
    } else if (kind !== "avoir") {
      attestation = REDUCED_RATE_ATTESTATION;
    }
  }

  const contact = [org.phone ? `Tél. ${formatPhone(org.phone)}` : null, org.email, s.website].filter(Boolean) as string[];
  const address = companyAddress(org);
  let subject = doc.subject;
  if (kind === "acompte" && source?.number) {
    const base = doc.depositPercent ? `Acompte de ${doc.depositPercent} % sur le devis n° ${source.number}` : `Acompte sur le devis n° ${source.number}`;
    subject = subject ? `${base} : ${subject}` : base;
  }
  // Versions d'un devis : le client voit laquelle il a sous les yeux (« Version Panasonic »).
  if (kind === "devis" && doc.variantLabel) subject = subject ? `${subject} (version ${doc.variantLabel})` : `Version ${doc.variantLabel}`;

  return {
    kind,
    title: DOC_LABELS[kind].title,
    draft: doc.status === "brouillon",
    vatApplicable: !franchise && articleLines.some((l) => l.taxRateBp > 0),
    grandTotalLabel: kind === "avoir" ? "Total de l'avoir TTC" : kind === "acompte" ? "Acompte à régler TTC" : undefined,
    number: doc.number ?? "",
    issueDate: formatIsoDate(doc.issueDate),
    extraDates,
    company: {
      name: s.tradeName ?? org.name,
      addressLines: address ? [address] : [],
      contactLines: contact,
      logo: logo ? { data: logo.data, format: logo.mime === "image/png" ? "png" : "jpg", width: logo.width, height: logo.height } : null,
    },
    client: clientBlock(client),
    site: site && !sameAddress(client, site) ? { label: site.label, lines: [site.addressLine1, site.addressLine2, `${site.postalCode} ${site.city}`].filter(Boolean) as string[] } : null,
    subject,
    lines: docLines,
    deductions: options
      .filter((o) => o.effect === "net_a_payer" && o.computedCents > 0)
      .map((o) => ({
        label: `${o.label}${o.percentBp != null ? ` ${formatRate(o.percentBp)}` : ""}${o.kind === "prime" && o.payer ? ` (${o.payer})` : ""}`,
        cents: o.computedCents,
      })),
    netToPayLabel: kind === "devis" ? "Reste à votre charge" : "Net à payer",
    mentions,
    footer: [identityLine(mentionsInput), insuranceLine(mentionsInput)].filter(Boolean) as string[],
    notes: [doc.publicNotes, kind === "devis" ? s.quoteFooter : s.invoiceFooter].filter(Boolean).join("\n") || null,
    attestation,
    signature: kind === "devis",
    bank:
      kind !== "devis" && kind !== "avoir" && s.iban
        ? `Règlement par virement : ${s.bankName ? `${s.bankName}, ` : ""}IBAN ${formatIban(s.iban)}${s.bic ? `, BIC ${s.bic}` : ""}`
        : null,
    cgv: kind === "devis" || kind === "facture" ? s.cgv : null,
    style: { primaryColor: s.primaryColor, accentColor: s.accentColor, template: s.template, logoPosition: s.logoPosition, font: s.font },
  };
}

// ─── Instantané (JSON) ────────────────────────────────────────────────────

export type DocSnapshot = Omit<DocData, "company"> & {
  company: Omit<DocData["company"], "logo"> & { logo: (Omit<NonNullable<DocData["company"]["logo"]>, "data"> & { data: string }) | null };
};

export function toSnapshot(d: DocData): DocSnapshot {
  const logo = d.company.logo;
  return { ...d, company: { ...d.company, logo: logo ? { ...logo, data: logo.data.toString("base64") } : null } };
}

export function fromSnapshot(s: DocSnapshot): DocData {
  const logo = s.company.logo;
  return { ...s, company: { ...s.company, logo: logo ? { ...logo, data: Buffer.from(logo.data, "base64") } : null } };
}

export function snapshotHash(s: DocSnapshot): string {
  return createHash("sha256").update(JSON.stringify(s)).digest("hex");
}
