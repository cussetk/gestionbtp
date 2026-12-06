/** Options de fin de document : remise, prorata, acompte, primes, autres (calculs purs). */
import { describe, expect, it } from "vitest";
import { balanceDue, balanceSplit, displayStatus, priceDocument, splitProrata, type LineInput } from "@/lib/documents";

const art = (ht: number, rateBp: number, taxRateId = `r${rateBp}`): LineInput & { taxRateId: string } => ({
  kind: "article",
  quantityX1000: 1000,
  unitPriceCents: ht,
  discountBp: 0,
  taxRateBp: rateBp,
  taxRateId,
});

describe("répartition", () => {
  it("ne perd aucun centime", () => {
    expect(splitProrata(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(splitProrata(1000, [3000, 1000])).toEqual([750, 250]);
    expect(splitProrata(0, [5, 5])).toEqual([0, 0]);
    expect(splitProrata(10, [0, 0])).toEqual([0, 0]);
  });
});

describe("remise avant TVA", () => {
  it("10 % sur deux taux : une ligne par taux, TVA recalculée", () => {
    const p = priceDocument([art(100000, 850), art(50000, 210)], [{ kind: "remise", percentBp: 1000, amountCents: null }]);
    expect(p.discountLines.map((d) => [d.taxRateBp, d.amountCents])).toEqual([
      [850, -10000],
      [210, -5000],
    ]);
    expect(p.totalHtCents).toBe(135000);
    expect(p.vat).toEqual([
      { rateBp: 850, baseCents: 90000, vatCents: 7650 },
      { rateBp: 210, baseCents: 45000, vatCents: 945 },
    ]);
    expect(p.totalTtcCents).toBe(135000 + 7650 + 945);
    expect(p.discountCents).toBe(15000);
    expect(p.netToPayCents).toBe(p.totalTtcCents);
  });

  it("remise en euros répartie au prorata, jamais plus que les articles", () => {
    const p = priceDocument([art(30000, 850), art(10000, 0)], [{ kind: "remise", percentBp: null, amountCents: 1000 }]);
    expect(p.discountLines.map((d) => d.amountCents)).toEqual([-750, -250]);
    const capped = priceDocument([art(5000, 850)], [{ kind: "remise", percentBp: null, amountCents: 9000 }]);
    expect(capped.totalHtCents).toBe(0);
    expect(capped.discountCents).toBe(5000);
  });

  it("une remise ne s'applique pas aux acomptes déjà facturés", () => {
    const deduction: LineInput = { kind: "deduction", quantityX1000: 1000, unitPriceCents: -30000, discountBp: 0, taxRateBp: 850 };
    const p = priceDocument([art(100000, 850), deduction], [{ kind: "remise", percentBp: 1000, amountCents: null }]);
    expect(p.discountCents).toBe(10000);
    expect(p.totalHtCents).toBe(100000 - 10000 - 30000);
  });
});

describe("après le TTC", () => {
  it("prorata sur le HT, prime avancée en euros, autre déduction : net à payer du client", () => {
    const p = priceDocument(
      [art(200000, 850)],
      [
        { kind: "prorata", percentBp: 200, amountCents: null },
        { kind: "prime", percentBp: null, amountCents: 30000, treatment: "avancee" },
        { kind: "autre", effect: "net_a_payer", percentBp: null, amountCents: 5000 },
      ],
    );
    expect(p.totalTtcCents).toBe(217000);
    expect(p.amounts).toEqual([4000, 30000, 5000]);
    expect(p.deductionCents).toBe(9000);
    expect(p.primeCents).toBe(30000);
    expect(p.netToPayCents).toBe(217000 - 9000 - 30000);
  });

  it("acompte, prime informative et mention : montant indicatif, totaux inchangés", () => {
    const p = priceDocument(
      [art(100000, 850)],
      [
        { kind: "acompte", percentBp: 3000, amountCents: null },
        { kind: "prime", percentBp: null, amountCents: 50000, treatment: "informative" },
        { kind: "autre", effect: "mention", percentBp: null, amountCents: 1200 },
      ],
    );
    expect(p.amounts).toEqual([32550, 50000, 1200]);
    expect(p.netToPayCents).toBe(p.totalTtcCents);
    expect(p.primeCents).toBe(0);
  });

  it("les pourcentages après TVA partent du montant remisé", () => {
    const p = priceDocument(
      [art(100000, 0)],
      [
        { kind: "remise", percentBp: 1000, amountCents: null },
        { kind: "prorata", percentBp: 100, amountCents: null },
      ],
    );
    expect(p.amounts).toEqual([10000, 900]);
  });
});

describe("reste à payer et statut", () => {
  const today = "2026-12-10";
  const base = { type: "facture" as const, status: "finalise" as const, validUntil: null, dueDate: "2027-01-10", totalTtcCents: 100000, creditedCents: 0 };
  it("la part du client réglée, la prime reste attendue", () => {
    const d = { ...base, deductionCents: 2000, primeCents: 30000, primePaidCents: 0, paidCents: 68000 };
    expect(balanceDue(d)).toBe(30000);
    expect(balanceSplit(d)).toEqual({ clientCents: 0, primeCents: 30000 });
    expect(displayStatus(d, today)).toBe("prime_attendue");
  });
  it("prime versée : payée ; client en retard même si la prime est arrivée", () => {
    expect(displayStatus({ ...base, deductionCents: 2000, primeCents: 30000, primePaidCents: 30000, paidCents: 98000 }, today)).toBe("payee");
    const late = { ...base, dueDate: "2026-12-01", deductionCents: 0, primeCents: 30000, primePaidCents: 30000, paidCents: 30000 };
    expect(balanceSplit(late)).toEqual({ clientCents: 70000, primeCents: 0 });
    expect(displayStatus(late, today)).toBe("en_retard");
  });
});
