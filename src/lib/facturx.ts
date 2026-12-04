/**
 * Facture électronique au format Factur-X / CII (norme EN 16931, profil « EN 16931 »).
 * Le XML est produit à l'émission et joint au PDF. La transmission via une plateforme agréée
 * (obligatoire pour les TPE au 1er septembre 2027) arrive au lot K.
 */

export type FxCategory = "S" | "E" | "AE";

export type FacturXInput = {
  number: string;
  /** 380 facture, 386 facture d'acompte, 381 avoir. */
  typeCode: "380" | "386" | "381";
  issueDate: string;
  serviceDate: string | null;
  dueDate: string | null;
  notes: string[];
  seller: {
    name: string;
    siren: string | null;
    vatNumber: string | null;
    line1: string | null;
    line2: string | null;
    postcode: string | null;
    city: string | null;
    iban: string | null;
    bic: string | null;
  };
  buyer: { name: string; siren: string | null; line1: string | null; line2: string | null; postcode: string | null; city: string | null };
  shipTo: { name: string; line1: string; line2: string | null; postcode: string; city: string } | null;
  purchaseOrderRef: string | null;
  precedingInvoice: string | null;
  lines: { name: string; quantityX1000: number; unit: string; netUnitPriceCents: number; totalCents: number; category: FxCategory; rateBp: number }[];
  taxes: { category: FxCategory; rateBp: number; baseCents: number; vatCents: number; exemptionReason: string | null }[];
  totals: { htCents: number; taxCents: number; ttcCents: number };
  paymentTerms: string | null;
  vatOnDebits: boolean;
};

const UNIT_CODES: Record<string, string> = {
  u: "C62",
  h: "HUR",
  j: "DAY",
  forfait: "LS",
  m: "MTR",
  m2: "MTK",
  m3: "MTQ",
  kg: "KGM",
  l: "LTR",
  lot: "LO",
  ens: "SET",
};

function esc(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const amount = (cents: number) => (cents / 100).toFixed(2);
const rate = (bp: number) => (bp / 100).toFixed(2);
const d102 = (iso: string) => iso.replace(/-/g, "");

function address(a: { line1: string | null; line2?: string | null; postcode: string | null; city: string | null }) {
  return `<ram:PostalTradeAddress>${a.postcode ? `<ram:PostcodeCode>${esc(a.postcode)}</ram:PostcodeCode>` : ""}${
    a.line1 ? `<ram:LineOne>${esc(a.line1)}</ram:LineOne>` : ""
  }${a.line2 ? `<ram:LineTwo>${esc(a.line2)}</ram:LineTwo>` : ""}${a.city ? `<ram:CityName>${esc(a.city)}</ram:CityName>` : ""}<ram:CountryID>FR</ram:CountryID></ram:PostalTradeAddress>`;
}

export function buildFacturX(x: FacturXInput): string {
  const lines = x.lines
    .map(
      (l, i) => `<ram:IncludedSupplyChainTradeLineItem>
<ram:AssociatedDocumentLineDocument><ram:LineID>${i + 1}</ram:LineID></ram:AssociatedDocumentLineDocument>
<ram:SpecifiedTradeProduct><ram:Name>${esc(l.name)}</ram:Name></ram:SpecifiedTradeProduct>
<ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${amount(l.netUnitPriceCents)}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${UNIT_CODES[l.unit] ?? "C62"}">${(l.quantityX1000 / 1000).toFixed(3)}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
<ram:SpecifiedLineTradeSettlement>
<ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>${l.category}</ram:CategoryCode><ram:RateApplicablePercent>${rate(l.rateBp)}</ram:RateApplicablePercent></ram:ApplicableTradeTax>
<ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${amount(l.totalCents)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
</ram:SpecifiedLineTradeSettlement>
</ram:IncludedSupplyChainTradeLineItem>`,
    )
    .join("\n");

  const taxes = x.taxes
    .map(
      (t) => `<ram:ApplicableTradeTax>
<ram:CalculatedAmount>${amount(t.vatCents)}</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode>${
        t.exemptionReason ? `<ram:ExemptionReason>${esc(t.exemptionReason)}</ram:ExemptionReason>` : ""
      }<ram:BasisAmount>${amount(t.baseCents)}</ram:BasisAmount><ram:CategoryCode>${t.category}</ram:CategoryCode>${
        t.category === "S" ? `<ram:DueDateTypeCode>${x.vatOnDebits ? "5" : "72"}</ram:DueDateTypeCode>` : ""
      }<ram:RateApplicablePercent>${rate(t.rateBp)}</ram:RateApplicablePercent>
</ram:ApplicableTradeTax>`,
    )
    .join("\n");

  const sellerTax = x.seller.vatNumber ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${esc(x.seller.vatNumber)}</ram:ID></ram:SpecifiedTaxRegistration>` : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
<rsm:ExchangedDocumentContext><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>
<rsm:ExchangedDocument>
<ram:ID>${esc(x.number)}</ram:ID><ram:TypeCode>${x.typeCode}</ram:TypeCode>
<ram:IssueDateTime><udt:DateTimeString format="102">${d102(x.issueDate)}</udt:DateTimeString></ram:IssueDateTime>
${x.notes.map((n) => `<ram:IncludedNote><ram:Content>${esc(n)}</ram:Content></ram:IncludedNote>`).join("")}
</rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction>
${lines}
<ram:ApplicableHeaderTradeAgreement>
<ram:SellerTradeParty><ram:Name>${esc(x.seller.name)}</ram:Name>${
    x.seller.siren ? `<ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">${esc(x.seller.siren)}</ram:ID></ram:SpecifiedLegalOrganization>` : ""
  }${address(x.seller)}${sellerTax}</ram:SellerTradeParty>
<ram:BuyerTradeParty><ram:Name>${esc(x.buyer.name)}</ram:Name>${
    x.buyer.siren ? `<ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">${esc(x.buyer.siren)}</ram:ID></ram:SpecifiedLegalOrganization>` : ""
  }${address(x.buyer)}</ram:BuyerTradeParty>
${x.purchaseOrderRef ? `<ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>${esc(x.purchaseOrderRef)}</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>` : ""}
</ram:ApplicableHeaderTradeAgreement>
<ram:ApplicableHeaderTradeDelivery>${
    x.shipTo ? `<ram:ShipToTradeParty><ram:Name>${esc(x.shipTo.name)}</ram:Name>${address(x.shipTo)}</ram:ShipToTradeParty>` : ""
  }${
    x.serviceDate
      ? `<ram:ActualDeliverySupplyChainEvent><ram:OccurrenceDateTime><udt:DateTimeString format="102">${d102(x.serviceDate)}</udt:DateTimeString></ram:OccurrenceDateTime></ram:ActualDeliverySupplyChainEvent>`
      : ""
  }</ram:ApplicableHeaderTradeDelivery>
<ram:ApplicableHeaderTradeSettlement>
<ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
${
  x.seller.iban && x.typeCode !== "381"
    ? `<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>58</ram:TypeCode><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${esc(x.seller.iban)}</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>${
        x.seller.bic ? `<ram:PayeeSpecifiedCreditorFinancialInstitution><ram:BICID>${esc(x.seller.bic)}</ram:BICID></ram:PayeeSpecifiedCreditorFinancialInstitution>` : ""
      }</ram:SpecifiedTradeSettlementPaymentMeans>`
    : ""
}
${taxes}
${
  x.paymentTerms || x.dueDate
    ? `<ram:SpecifiedTradePaymentTerms>${x.paymentTerms ? `<ram:Description>${esc(x.paymentTerms)}</ram:Description>` : ""}${
        x.dueDate ? `<ram:DueDateDateTime><udt:DateTimeString format="102">${d102(x.dueDate)}</udt:DateTimeString></ram:DueDateDateTime>` : ""
      }</ram:SpecifiedTradePaymentTerms>`
    : ""
}
<ram:SpecifiedTradeSettlementHeaderMonetarySummation>
<ram:LineTotalAmount>${amount(x.totals.htCents)}</ram:LineTotalAmount>
<ram:TaxBasisTotalAmount>${amount(x.totals.htCents)}</ram:TaxBasisTotalAmount>
<ram:TaxTotalAmount currencyID="EUR">${amount(x.totals.taxCents)}</ram:TaxTotalAmount>
<ram:GrandTotalAmount>${amount(x.totals.ttcCents)}</ram:GrandTotalAmount>
<ram:DuePayableAmount>${amount(x.totals.ttcCents)}</ram:DuePayableAmount>
</ram:SpecifiedTradeSettlementHeaderMonetarySummation>
${x.precedingInvoice ? `<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>${esc(x.precedingInvoice)}</ram:IssuerAssignedID></ram:InvoiceReferencedDocument>` : ""}
</ram:ApplicableHeaderTradeSettlement>
</rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`;
}
