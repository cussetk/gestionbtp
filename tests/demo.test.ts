/**
 * Espace de démonstration : création par le gestionnaire, données fictives cohérentes,
 * aucune restriction (actif d'office, mentions légales non bloquantes), PDF marqués, remise à zéro.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { eq, like } from "drizzle-orm";
import { getDb, withTenant } from "@/db";
import { clients, organizations, users } from "@/db/schema";
import { getSessionContext, signIn, signUp } from "@/server/auth";
import type { Ctx } from "@/server/clients";
import { countClients } from "@/server/clients";
import { createDemoSpace, fakeSignaturePng, listDemoSpaces, resetDemoSpace } from "@/server/demo";
import { documentPdf, finalizeDocument, listDocuments } from "@/server/documents";
import { listOpportunities } from "@/server/opportunities";
import { listContracts } from "@/server/contracts";
import { listJobs } from "@/server/jobs";
import { signUpInput } from "@/lib/validation";
import { checkCompliance } from "@/lib/compliance";

let admin: { userId: string; isPlatformAdmin: boolean };
let token: string;
let ctx: Ctx;

beforeAll(async () => {
  const { token: t } = await signUp(signUpInput.parse({ orgName: "Plateforme", fullName: "Gestionnaire", email: "demo-admin@test.fr", password: "motdepasse-solide" }));
  const s = (await getSessionContext(t))!;
  admin = { userId: s.userId, isPlatformAdmin: true };
}, 120_000);

describe("espace de démonstration", () => {
  it("réservé au gestionnaire", async () => {
    await expect(createDemoSpace({ userId: admin.userId, isPlatformAdmin: false }, { fullName: "X", email: "x@test.fr", password: "motdepasse-solide" })).rejects.toThrow("gestionnaire");
  });

  it("création : actif, rempli, sans restriction", async () => {
    const { orgId } = await createDemoSpace(admin, { fullName: "Kévin Démo", email: "demo@test.fr", password: "motdepasse-demo" });
    token = (await signIn("demo@test.fr", "motdepasse-demo")).token;
    const s = (await getSessionContext(token))!;
    expect([s.orgId, s.orgStatus, s.isDemo, s.role]).toEqual([orgId, "active", true, "proprietaire"]);
    ctx = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };

    expect(await countClients(ctx)).toBe(8);
    const opp = await listOpportunities(ctx);
    expect(new Set(opp.items.map((i) => i.kind))).toEqual(new Set(["entretien", "etancheite", "devis", "impaye", "contrat"]));
    const { counts } = await listContracts(ctx);
    expect(counts.factures).toBeGreaterThanOrEqual(1);
    const jobs = await listJobs(ctx, { filter: "tous" });
    const lacroix = jobs.find((j) => j.subject?.includes("2 splits muraux"));
    expect(lacroix?.result.marginCents).toBeGreaterThan(0);

    // Les mentions légales manquantes (n° de TVA…) ne bloquent pas l'émission.
    const draft = (await listDocuments(ctx, { family: "devis" })).rows.find((d) => d.status === "brouillon")!;
    const { number } = await finalizeDocument(ctx, draft.id);
    expect(number).toMatch(/^D/);
    const pdf = await documentPdf(ctx, draft.id);
    expect(pdf.pdf.subarray(0, 4).toString()).toBe("%PDF");
    const { PDFDocument } = await import("pdf-lib");
    expect((await PDFDocument.load(pdf.pdf)).getPageCount()).toBeGreaterThan(0);
  }, 120_000);

  it("la conformité reste bloquante pour un vrai espace", () => {
    const base = { org: { name: "X", siret: null, addressLine1: null, postalCode: null, city: null, email: null, phone: null, fluidCapacityCertificate: null }, settings: { legalForm: null, shareCapitalCents: null, registration: null, vatRegime: "reel" as const, vatNumber: null, insurerName: null, insurancePolicy: null, insuranceCoverage: null, iban: null, cgv: null }, activeTaxRates: 1, hasLogo: false };
    expect(checkCompliance(base).some((i) => i.level === "bloquant")).toBe(true);
    expect(checkCompliance({ ...base, org: { ...base.org, plan: "demo" } }).some((i) => i.level === "bloquant")).toBe(false);
  });

  it("remise à zéro : données neuves, compte toujours connecté", async () => {
    const before = ctx.orgId;
    const { orgId } = await resetDemoSpace(admin, before);
    expect(orgId).not.toBe(before);
    const s = (await getSessionContext(token))!;
    expect(s.orgId).toBe(orgId);
    const db = await getDb();
    expect(await db.select().from(organizations).where(eq(organizations.id, before))).toEqual([]);
    expect(await db.select({ id: clients.id }).from(clients).where(eq(clients.orgId, before))).toEqual([]);
    expect(await db.select({ id: users.id }).from(users).where(like(users.email, `%.${before.slice(0, 8)}@demo.invalid`))).toEqual([]);
    expect(await countClients({ orgId, userId: s.userId, permissions: s.permissions })).toBe(8);
    expect((await listDemoSpaces(admin)).map((d) => d.owner?.email)).toEqual(["demo@test.fr"]);
  }, 120_000);

  it("un vrai espace ne peut pas être effacé", async () => {
    const real = (await getSessionContext((await signIn("demo-admin@test.fr", "motdepasse-solide")).token))!;
    await expect(resetDemoSpace(admin, real.orgId)).rejects.toThrow();
    expect(await countClients({ orgId: real.orgId, userId: real.userId, permissions: real.permissions })).toBe(0);
  });

  it("withTenant : rôle restreint et entreprise posés en une requête", async () => {
    const orgId = crypto.randomUUID();
    const r = (await withTenant(orgId, (tx) => tx.execute("select current_user as u, current_setting('app.org_id') as o"))) as unknown as { rows: { u: string; o: string }[] };
    expect(r.rows[0]).toEqual({ u: "app_tenant", o: orgId });
    const db = await getDb();
    const after = (await db.execute("select current_user as u")) as unknown as { rows: { u: string }[] };
    expect(after.rows[0].u).not.toBe("app_tenant");
  });

  it("signature factice : PNG valide", () => {
    const png = fakeSignaturePng();
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.length).toBeGreaterThan(100);
  });
});
