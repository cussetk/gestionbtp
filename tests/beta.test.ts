/**
 * Préparation de la bêta : blocage des connexions, lien de nouveau mot de passe, conditions acceptées,
 * règlements annulables mais jamais modifiables ni supprimables, sauvegarde quotidienne.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { organizations, passwordResets, users } from "@/db/schema";
import { AuthError, consumePasswordReset, createPasswordReset, getSessionContext, peekPasswordReset, signIn, signUp, TERMS_VERSION } from "@/server/auth";
import type { Ctx } from "@/server/clients";
import { createDemoSpace, resetDemoSpace } from "@/server/demo";
import { accountingPeriod, exportFec } from "@/server/accounting";
import { cancelPayment, DocumentError, getDocument } from "@/server/documents";
import { acceptInvitation, createInvitation, memberResetLink } from "@/server/team";
import { adminResetLink } from "@/server/admin";
import { expiredBackups, runDailyBackup } from "@/server/backup";
import { salesFigures } from "@/server/dashboard";
import { parsePeriod } from "@/lib/accounting";
import { ForbiddenError } from "@/lib/permissions";
import { acceptInvitationInput, invitationInput, passwordResetInput, signUpInput } from "@/lib/validation";

let owner: Ctx;
let member: Ctx;
let admin: { userId: string; isPlatformAdmin: boolean };
const MEMBER_EMAIL = "beta-membre@test.fr";

beforeAll(async () => {
  const { token } = await signUp(signUpInput.parse({ orgName: "Bêta", fullName: "Patron", email: "beta-owner@test.fr", password: "motdepasse-solide", timezone: "America/Guadeloupe" }), {
    acceptedTerms: true,
  });
  const s = (await getSessionContext(token))!;
  owner = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  const inv = await createInvitation(owner, invitationInput.parse({ fullName: "Membre", email: MEMBER_EMAIL, permissions: ["clients.voir"] }));
  const m = (await getSessionContext((await acceptInvitation(acceptInvitationInput.parse({ token: inv.token, fullName: "Membre", password: "motdepasse-membre" }))).token))!;
  member = { orgId: m.orgId, userId: m.userId, permissions: m.permissions };
  admin = { userId: s.userId, isPlatformAdmin: true };
}, 60_000);

describe("inscription", () => {
  it("enregistre la date et la version des conditions acceptées", async () => {
    const [org] = await (await getDb()).select().from(organizations).where(eq(organizations.id, owner.orgId));
    expect(org.termsVersion).toBe(TERMS_VERSION);
    expect(org.termsAcceptedAt).toBeInstanceOf(Date);
  });
});

describe("connexion", () => {
  it("bloque le compte 15 minutes après 5 essais manqués, même avec le bon mot de passe", async () => {
    for (let i = 0; i < 4; i++) await expect(signIn(MEMBER_EMAIL, "mauvais-mot-de-passe")).rejects.toThrow("incorrect");
    await expect(signIn(MEMBER_EMAIL, "mauvais-mot-de-passe")).rejects.toThrow(/Trop d'essais/);
    await expect(signIn(MEMBER_EMAIL, "motdepasse-membre")).rejects.toThrow(/Trop d'essais/);
    const db = await getDb();
    // Délai écoulé : le bon mot de passe passe et remet le compteur à zéro.
    await db.update(users).set({ lockedUntil: new Date(Date.now() - 1000) }).where(eq(users.email, MEMBER_EMAIL));
    await expect(signIn(MEMBER_EMAIL, "motdepasse-membre")).resolves.toHaveProperty("token");
    const [u] = await db.select().from(users).where(eq(users.email, MEMBER_EMAIL));
    expect(u.failedLogins).toBe(0);
    expect(u.lockedUntil).toBeNull();
  });

  it("un succès entre deux erreurs remet le compteur à zéro", async () => {
    for (let i = 0; i < 4; i++) await expect(signIn(MEMBER_EMAIL, "faux")).rejects.toThrow("incorrect");
    await signIn(MEMBER_EMAIL, "motdepasse-membre");
    await expect(signIn(MEMBER_EMAIL, "faux")).rejects.toThrow("incorrect");
  });
});

describe("nouveau mot de passe", () => {
  it("lien du responsable : usage unique, sessions fermées, ancien lien invalidé", async () => {
    const session = await signIn(MEMBER_EMAIL, "motdepasse-membre");
    const first = await memberResetLink(owner, member.userId);
    const link = await memberResetLink(owner, member.userId);
    expect(await peekPasswordReset(first.token)).toBeNull();
    expect(await peekPasswordReset(link.token)).toMatchObject({ email: MEMBER_EMAIL });
    expect(link.expiresAt.getTime() - Date.now()).toBeGreaterThan(23 * 3_600_000);

    await consumePasswordReset(link.token, "nouveau-mot-de-passe");
    expect(await getSessionContext(session.token)).toBeNull();
    await expect(consumePasswordReset(link.token, "encore-un-autre")).rejects.toBeInstanceOf(AuthError);
    await expect(signIn(MEMBER_EMAIL, "motdepasse-membre")).rejects.toThrow("incorrect");
    await expect(signIn(MEMBER_EMAIL, "nouveau-mot-de-passe")).resolves.toHaveProperty("token");
  });

  it("le lien débloque aussi un compte bloqué ; un lien expiré est refusé", async () => {
    const db = await getDb();
    await db.update(users).set({ lockedUntil: new Date(Date.now() + 600_000) }).where(eq(users.email, MEMBER_EMAIL));
    const { token } = await createPasswordReset(member.userId, owner.userId);
    await consumePasswordReset(token, "mot-de-passe-trois");
    await expect(signIn(MEMBER_EMAIL, "mot-de-passe-trois")).resolves.toHaveProperty("token");

    const old = await createPasswordReset(member.userId, owner.userId);
    await db.update(passwordResets).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(passwordResets.userId, member.userId));
    expect(await peekPasswordReset(old.token)).toBeNull();
    await expect(consumePasswordReset(old.token, "mot-de-passe-quatre")).rejects.toBeInstanceOf(AuthError);
  });

  it("droits : un membre sans gestion d'équipe ne crée pas de lien ; le gestionnaire de la plateforme oui", async () => {
    await expect(memberResetLink(member, owner.userId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(adminResetLink({ userId: member.userId, isPlatformAdmin: false }, owner.orgId, owner.userId)).rejects.toThrow();
    const r = await adminResetLink(admin, owner.orgId, owner.userId);
    expect(await peekPasswordReset(r.token)).toMatchObject({ email: "beta-owner@test.fr" });
  });

  it("validation du formulaire", () => {
    const T = "x".repeat(30);
    expect(passwordResetInput.safeParse({ token: T, password: "court", confirm: "court" }).success).toBe(false);
    expect(passwordResetInput.safeParse({ token: T, password: "assez-long-1", confirm: "different-1" }).success).toBe(false);
    expect(passwordResetInput.safeParse({ token: T, password: "assez-long-1", confirm: "assez-long-1" }).success).toBe(true);
  });
});

describe("règlements verrouillés (jeu de démo)", () => {
  let demo: Ctx;
  let demoOrgId: string;

  beforeAll(async () => {
    const { orgId } = await createDemoSpace(admin, { fullName: "Démo bêta", email: "beta-demo@test.fr", password: "motdepasse-solide" });
    demoOrgId = orgId;
    const s = (await getSessionContext((await signIn("beta-demo@test.fr", "motdepasse-solide")).token))!;
    demo = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  }, 120_000);

  it("la base refuse la suppression et la modification d'un règlement", async () => {
    const db = await getDb();
    const rows = (await db.execute(sql`select id from document_payments where org_id = ${demoOrgId} limit 1`)) as unknown as { rows: { id: string }[] };
    const id = rows.rows[0].id;
    await expect(db.execute(sql`delete from document_payments where id = ${id}`)).rejects.toThrow();
    await expect(db.execute(sql`update document_payments set amount_cents = amount_cents + 1 where id = ${id}`)).rejects.toThrow();
    await expect(db.execute(sql`update document_payments set deleted_at = now() where id = ${id}`)).rejects.toThrow();
    // Le pointage bancaire reste possible.
    await db.execute(sql`update document_payments set bank_checked_on = '2026-12-01' where id = ${id}`);
    await db.execute(sql`update document_payments set bank_checked_on = null where id = ${id}`);
  });

  it("annulation : sort des encaissements, contrepassée en comptabilité, définitive", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const period = parsePeriod(`E${today.slice(0, 4)}`, 1, today);
    const before = await accountingPeriod(demo, period);
    const pay = before.clientPayments.find((p) => !p.cancelledOn)!;
    const collectedBefore = (await salesFigures(demo)).invoices!.collectedMonthCents;

    await cancelPayment(demo, pay.id, "Chèque impayé");
    const { doc, payments } = await getDocument(demo, pay.documentId);
    expect(payments.find((p) => p.id === pay.id)).toMatchObject({ cancelReason: "Chèque impayé" });
    expect(doc.paidCents).toBe(payments.filter((p) => !p.cancelledAt).reduce((t, p) => t + p.amountCents, 0));
    if (pay.paidOn >= `${today.slice(0, 7)}-01`) expect((await salesFigures(demo)).invoices!.collectedMonthCents).toBe(collectedBefore - pay.amountCents);

    const after = await accountingPeriod(demo, period);
    expect(after.clientPayments.find((p) => p.id === pay.id)!.cancelledOn).not.toBeNull();
    const fec = await exportFec(demo, today);
    expect(fec.content).toContain("Annulation règlement");
    const rows = fec.content.replace(/\r\n$/, "").split("\r\n").slice(1).map((r) => r.split("\t"));
    const num = (v: string) => Math.round(Number(v.replace(",", ".")) * 100);
    const byEntry = new Map<string, number>();
    for (const r of rows) byEntry.set(`${r[0]}${r[2]}`, (byEntry.get(`${r[0]}${r[2]}`) ?? 0) + num(r[11]) - num(r[12]));
    expect([...byEntry.values()].every((v) => v === 0)).toBe(true);

    await expect(cancelPayment(demo, pay.id, "deux fois")).rejects.toBeInstanceOf(DocumentError);
    const db = await getDb();
    await expect(db.execute(sql`update document_payments set cancel_reason = 'autre' where id = ${pay.id}`)).rejects.toThrow();
  });

  it("la remise à zéro d'un espace de démo supprime encore ses règlements", async () => {
    const { orgId } = await resetDemoSpace(admin, demoOrgId);
    const db = await getDb();
    const left = (await db.execute(sql`select count(*)::int as n from document_payments where org_id = ${demoOrgId}`)) as unknown as { rows: { n: number }[] };
    expect(left.rows[0].n).toBe(0);
    const fresh = (await db.execute(sql`select count(*)::int as n from document_payments where org_id = ${orgId}`)) as unknown as { rows: { n: number }[] };
    expect(fresh.rows[0].n).toBeGreaterThan(0);
  });
});

describe("sauvegarde quotidienne", () => {
  const now = new Date("2026-12-10T07:00:30Z");
  const branch = (name: string, created: string, extra = {}) => ({ id: `br-${name}`, name, created_at: created, ...extra });
  const existing = [
    branch("main", "2026-11-09T18:39:46Z", { default: true }),
    branch("sauvegarde-2026-12-02", "2026-12-02T07:00:05Z"),
    branch("sauvegarde-2026-12-03", "2026-12-03T07:01:10Z"),
    branch("sauvegarde-2026-12-04", "2026-12-04T07:00:40Z"),
    branch("essai", "2026-11-01T00:00:00Z"),
  ];

  it("ne garde que 7 copies, jamais la branche principale ni une autre branche", () => {
    expect(expiredBackups(existing, now).map((b) => b.name)).toEqual(["sauvegarde-2026-12-02", "sauvegarde-2026-12-03"]);
  });

  it("supprime d'abord les anciennes, puis crée celle du jour une seule fois", async () => {
    const calls: string[] = [];
    let list = existing;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push(`${init.method} ${url.replace(/^.*\/projects\/p1/, "")}${init.body ? ` ${init.body}` : ""}`);
      expect((init.headers as Record<string, string>).authorization).toBe("Bearer cle");
      return new Response(JSON.stringify(init.method === "GET" ? { branches: list } : {}), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await runDailyBackup({ apiKey: "cle", projectId: "p1", now, fetchImpl });
    expect(r).toEqual({ created: "sauvegarde-2026-12-10", alreadyDone: false, deleted: ["sauvegarde-2026-12-02", "sauvegarde-2026-12-03"] });
    expect(calls).toEqual([
      "GET /branches",
      "DELETE /branches/br-sauvegarde-2026-12-02",
      "DELETE /branches/br-sauvegarde-2026-12-03",
      'POST /branches {"branch":{"name":"sauvegarde-2026-12-10"}}',
    ]);
    list = [branch("main", "2026-11-09T18:39:46Z", { default: true }), branch("sauvegarde-2026-12-10", "2026-12-10T07:00:31Z")];
    calls.length = 0;
    expect(await runDailyBackup({ apiKey: "cle", projectId: "p1", now, fetchImpl })).toMatchObject({ created: null, alreadyDone: true });
    expect(calls).toEqual(["GET /branches"]);
  });

  it("une erreur de Neon remonte", async () => {
    const fetchImpl = (async () => new Response("quota", { status: 422 })) as unknown as typeof fetch;
    await expect(runDailyBackup({ apiKey: "cle", projectId: "p1", now, fetchImpl })).rejects.toThrow("422");
  });
});
