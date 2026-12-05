/**
 * Lot J : pré-comptabilité, espace comptable, FEC.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { organizations } from "@/db/schema";
import { getSessionContext, signUp } from "@/server/auth";
import type { Ctx } from "@/server/clients";
import { seedDemoData } from "@/server/demo";
import { accountingPeriod, accountingSettingsFor, exportFec, setBankChecked, updateAccountingSettings } from "@/server/accounting";
import { acceptInvitation, createInvitation } from "@/server/team";
import {
  DEFAULT_ACCOUNTING,
  FEC_FIELDS,
  applyLettering,
  clientPaymentEntry,
  fecFileName,
  fiscalYear,
  isBalanced,
  letterCode,
  parsePeriod,
  purchaseEntry,
  salesEntry,
  toCsv,
  toFec,
  type SalesDoc,
} from "@/lib/accounting";
import { ForbiddenError, PRESETS } from "@/lib/permissions";
import { acceptInvitationInput, accountingSettingsInput, invitationInput, signUpInput } from "@/lib/validation";

const S = DEFAULT_ACCOUNTING;
const client = { code: "C0001", name: "DURAND Marie" };

function doc(over: Partial<SalesDoc>): SalesDoc {
  return { id: "f1", type: "facture", number: "FAC-2026-0001", issueDate: "2026-11-10", validDate: "2026-11-10", sourceId: null, totalHtCents: 0, totalTaxCents: 0, totalTtcCents: 0, client, lines: [], ...over };
}

describe("écritures", () => {
  it("facture : marchandises et prestations, deux taux, équilibrée", () => {
    const e = salesEntry(
      doc({
        totalHtCents: 150_000,
        totalTaxCents: 12_750 + 0,
        totalTtcCents: 162_750,
        lines: [
          { kind: "section", itemKind: null, totalHtCents: 0, taxRateBp: 0 },
          { kind: "article", itemKind: "produit", totalHtCents: 100_000, taxRateBp: 850 },
          { kind: "article", itemKind: "prestation", totalHtCents: 50_000, taxRateBp: 850 },
        ],
      }),
      S,
    );
    expect(isBalanced(e)).toBe(true);
    expect(e.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([
      ["411000", 162_750, 0],
      ["707000", 0, 100_000],
      ["706000", 0, 50_000],
      ["445710", 0, 12_750],
    ]);
    expect(e.lines[0].auxNum).toBe("C0001");
  });

  it("acompte puis facture finale : compte 4191 crédité puis débité ; avoir inversé", () => {
    const acompte = salesEntry(doc({ type: "acompte", totalHtCents: 30_000, totalTaxCents: 2_550, totalTtcCents: 32_550, lines: [{ kind: "article", itemKind: null, totalHtCents: 30_000, taxRateBp: 850 }] }), S);
    expect(acompte.lines.find((l) => l.account === "419100")).toMatchObject({ credit: 30_000 });
    const final = salesEntry(
      doc({
        totalHtCents: 70_000,
        totalTaxCents: 5_950,
        totalTtcCents: 75_950,
        lines: [
          { kind: "article", itemKind: "prestation", totalHtCents: 100_000, taxRateBp: 850 },
          { kind: "deduction", itemKind: null, totalHtCents: -30_000, taxRateBp: 850 },
        ],
      }),
      S,
    );
    expect(isBalanced(final)).toBe(true);
    expect(final.lines.find((l) => l.account === "419100")).toMatchObject({ debit: 30_000, credit: 0 });
    const avoir = salesEntry(doc({ id: "a1", type: "avoir", sourceId: "f1", totalHtCents: 10_000, totalTaxCents: 850, totalTtcCents: 10_850, lines: [{ kind: "article", itemKind: "prestation", totalHtCents: 10_000, taxRateBp: 850 }] }), S);
    expect(avoir.lines[0]).toMatchObject({ account: "411000", debit: 0, credit: 10_850, letterKey: "c:f1" });
    expect(isBalanced(avoir)).toBe(true);
  });

  it("achat, règlement, lettrage", () => {
    const pa = purchaseEntry({ id: "p1", number: "FA-1", invoiceDate: "2026-11-02", validDate: "2026-11-02", category: "materiel", totalHtCents: 10_000, totalTaxCents: 850, totalTtcCents: 10_850, supplier: { code: "F0001", name: "Grossiste" } }, S);
    expect(pa.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([
      ["607000", 10_000, 0],
      ["445660", 850, 0],
      ["401000", 0, 10_850],
    ]);
    const f = salesEntry(doc({ totalHtCents: 10_000, totalTaxCents: 850, totalTtcCents: 10_850, lines: [{ kind: "article", itemKind: "prestation", totalHtCents: 10_000, taxRateBp: 850 }] }), S);
    const p1 = clientPaymentEntry({ id: "r1", documentId: "f1", documentNumber: "FAC-2026-0001", paidOn: "2026-11-20", validDate: "2026-11-20", amountCents: 5_000, method: "virement", client }, S);
    const p2 = clientPaymentEntry({ id: "r2", documentId: "f1", documentNumber: "FAC-2026-0001", paidOn: "2026-11-25", validDate: "2026-11-25", amountCents: 5_850, method: "especes", client }, S);
    expect(p2.journal).toBe("cash");
    const entries = [f, p1, p2, pa];
    applyLettering(entries);
    expect([f.lines[0].letter, p1.lines[1].letter, p2.lines[1].letter]).toEqual(["A", "A", "A"]);
    expect(f.lines[0].letterDate).toBe("2026-11-25");
    expect(pa.lines[2].letter).toBeUndefined(); // pas encore payée
    expect([letterCode(0), letterCode(25), letterCode(26), letterCode(27)]).toEqual(["A", "Z", "AA", "AB"]);
  });

  it("fichier FEC : en-tête, tabulations, dates, montants, numérotation continue", () => {
    const f = salesEntry(doc({ totalHtCents: 123_456, totalTaxCents: 10_494, totalTtcCents: 133_950, lines: [{ kind: "article", itemKind: "prestation", totalHtCents: 123_456, taxRateBp: 850 }] }), S);
    const g = salesEntry(doc({ id: "f2", number: "FAC-2026-0002", issueDate: "2026-11-12", totalHtCents: 1_000, totalTaxCents: 85, totalTtcCents: 1_085, lines: [{ kind: "article", itemKind: "prestation", totalHtCents: 1_000, taxRateBp: 850 }] }), S);
    const fec = toFec([g, f], S);
    const rows = fec.replace(/\r\n$/, "").split("\r\n").map((r) => r.split("\t"));
    expect(rows[0]).toEqual([...FEC_FIELDS]);
    expect(rows.every((r) => r.length === 18)).toBe(true);
    expect(rows[1].slice(0, 5)).toEqual(["VT", "Journal des ventes", "VT000001", "20261110", "411000"]);
    expect(rows[1][11]).toBe("1339,50");
    expect(rows[1][12]).toBe("0,00");
    expect(rows.slice(1).map((r) => r[2])).toEqual(["VT000001", "VT000001", "VT000001", "VT000002", "VT000002", "VT000002"]);
    expect(fecFileName("732829320", "2026-12-31")).toBe("732829320FEC20261231.txt");
  });

  it("exercice, périodes, CSV, réglages", () => {
    expect(fiscalYear(1, "2026-11-10")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(fiscalYear(7, "2026-03-10")).toEqual({ from: "2025-07-01", to: "2026-06-30" });
    expect(parsePeriod("2026-02", 1, "2026-12-05")).toMatchObject({ from: "2026-02-01", to: "2026-02-28", kind: "mois" });
    expect(parsePeriod("E2025", 7, "2026-12-05")).toMatchObject({ from: "2025-07-01", to: "2026-06-30", label: "Exercice 2025-26" });
    expect(parsePeriod(undefined, 1, "2026-12-05").key).toBe("2026-12");
    expect(toCsv(["A", "B"], [["x;y", 1234]])).toBe('﻿A;B\r\n"x;y";12,34\r\n');
    expect(() => accountingSettingsInput.parse({ ...S, accounts: { ...S.accounts, clients: "41 1" } })).toThrow();
  });
});

let owner: Ctx;
let accountant: Ctx;
let tech: Ctx;

beforeAll(async () => {
  const { token } = await signUp(signUpInput.parse({ orgName: "Compta", fullName: "Patron", email: "j-owner@test.fr", password: "motdepasse-solide", timezone: "America/Guadeloupe" }));
  const s = (await getSessionContext(token))!;
  owner = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  await (await getDb()).update(organizations).set({ plan: "demo" }).where(eq(organizations.id, owner.orgId));
  await seedDemoData(owner.orgId, owner.userId);
  const join = async (email: string, permissions: string[]) => {
    const inv = await createInvitation(owner, invitationInput.parse({ fullName: email, email, permissions }));
    const x = (await getSessionContext((await acceptInvitation(acceptInvitationInput.parse({ token: inv.token, fullName: email, password: "motdepasse-membre" }))).token))!;
    return { orgId: x.orgId, userId: x.userId, permissions: x.permissions };
  };
  accountant = await join("j-compta@test.fr", PRESETS.find((p) => p.key === "comptable")!.permissions);
  tech = await join("j-tech@test.fr", ["clients.voir", "interventions.realiser"]);
}, 120_000);

describe("espace comptable sur le jeu de démo", () => {
  it("FEC de l'exercice : toutes les écritures équilibrées, lettrage, codes auxiliaires", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const fec = await exportFec(accountant, today);
    const rows = fec.content.replace(/\r\n$/, "").split("\r\n").slice(1).map((r) => r.split("\t"));
    expect(rows.length).toBeGreaterThan(20);
    const byNum = new Map<string, number>();
    const num = (v: string) => Math.round(Number(v.replace(",", ".")) * 100);
    for (const r of rows) byNum.set(`${r[0]}${r[2]}`, (byNum.get(`${r[0]}${r[2]}`) ?? 0) + num(r[11]) - num(r[12]));
    expect([...byNum.values()].every((v) => v === 0)).toBe(true);
    expect(fec.filename).toMatch(/^000000000FEC\d{4}1231\.txt$/);
    // Facture Lacroix payée par virement : lettrée avec son règlement.
    const lacroix = rows.filter((r) => r[7].startsWith("LACROIX") && r[4] === "411000");
    expect(lacroix.length).toBeGreaterThanOrEqual(2);
    expect(new Set(lacroix.map((r) => r[13]))).toEqual(new Set(["A"]));
    expect(rows.find((r) => r[6].startsWith("C0"))).toBeTruthy();
    expect(rows.find((r) => r[6].startsWith("F0"))).toBeTruthy();
    // Facture impayée du cabinet : pas de lettre.
    expect(rows.filter((r) => r[7].startsWith("Cabinet") && r[4] === "411000").every((r) => r[13] === "")).toBe(true);
  });

  it("journaux, TVA et pointage d'une période", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const period = parsePeriod(`E${today.slice(0, 4)}`, 1, today);
    const p = await accountingPeriod(accountant, period);
    expect(p.sales.length).toBeGreaterThanOrEqual(4);
    expect(p.purchases.length).toBeGreaterThanOrEqual(3);
    expect(p.vat.collected[0].rateBp).toBe(850);
    expect(p.vat.onPayments.reduce((t, v) => t + v.vatCents, 0)).toBeGreaterThan(0);
    const pay = p.clientPayments[0];
    await setBankChecked(accountant, "client", pay.id, true);
    expect((await accountingPeriod(accountant, period)).clientPayments.find((x) => x.id === pay.id)!.bankCheckedOn).not.toBeNull();
    await setBankChecked(accountant, "client", pay.id, false);
    await expect(accountingPeriod(tech, period)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("plan comptable personnalisé repris dans le FEC", async () => {
    const s = await accountingSettingsFor(owner);
    await updateAccountingSettings(owner, { ...s, accounts: { ...s.accounts, salesServices: "706100" }, vatByRate: { "850": "445718" }, journals: { ...s.journals, sales: { code: "VE", label: "Ventes" } } });
    const fec = await exportFec(owner, new Date().toISOString().slice(0, 10));
    expect(fec.content).toContain("\t706100\t");
    expect(fec.content).toContain("\t445718\t");
    expect(fec.content).toContain("\nVE\tVentes\tVE000001\t");
  });
});
