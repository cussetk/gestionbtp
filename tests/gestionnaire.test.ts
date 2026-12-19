/**
 * Espace gestionnaire : abonnements (Stripe et manuels), MRR, santé des comptes, double
 * authentification et rôles, prospection.
 */
import { beforeAll, describe, expect, it } from "vitest";
import Stripe from "stripe";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { organizations, sessions, users } from "@/db/schema";
import { getSessionContext, hashToken, signUp } from "@/server/auth";
import { setOrganizationStatus } from "@/server/admin";
import { handleStripeEvent, orgSubscription, recordManualPayment, setManualSubscription, stopManualSubscription } from "@/server/billing";
import { orgsHealth, saasDashboard } from "@/server/admin-metrics";
import {
  addAdmin,
  beginTwoFactor,
  confirmTwoFactor,
  listAdmins,
  removeAdmin,
  setAdminRole,
  setTwoFactorRequired,
  verifyAdminSession,
} from "@/server/admin-security";
import { decryptSecret, encryptSecret, generateSecret, hotp, totp, verifyTotp } from "@/server/totp";
import { importProspects, linkProspectOrg, listProspects, logProspectActivity, moveProspect, prospectionDashboard, saveProspect } from "@/server/prospects";
import { mrrAt, mrrOf, subscriptionAmountCents } from "@/lib/billing";
import { accountHealth } from "@/lib/health";
import { fillTemplate, parseProspectCsv, whatsappNumber } from "@/lib/prospects";
import { addDays, localDate } from "@/lib/dates";
import { signUpInput } from "@/lib/validation";

const TZ = "America/Guadeloupe";
let adminUserId: string;
let adminToken: string;
let orgId: string;

beforeAll(async () => {
  const a = await signUp(signUpInput.parse({ orgName: "Plateforme", fullName: "Kévin Admin", email: "gest-admin@test.fr", password: "motdepasse-solide", timezone: TZ }), { acceptedTerms: true });
  adminToken = a.token;
  adminUserId = (await getSessionContext(a.token))!.userId;
  const db = await getDb();
  await db.update(users).set({ isPlatformAdmin: true }).where(eq(users.id, adminUserId));
  const c = await signUp(signUpInput.parse({ orgName: "Clim Client", fullName: "Paul Client", phone: "0690 12 34 56", email: "gest-client@test.fr", password: "motdepasse-solide", timezone: TZ }), { acceptedTerms: true });
  orgId = c.orgId;
  await setOrganizationStatus({ userId: adminUserId, isPlatformAdmin: true }, orgId, "active");
}, 60_000);

describe("règles", () => {
  it("calcule le montant d'une formule et le MRR", () => {
    expect(subscriptionAmountCents("pro", "mensuel", 3)).toBe(3990);
    expect(subscriptionAmountCents("pro", "mensuel", 5)).toBe(3990 + 2 * 700);
    expect(subscriptionAmountCents("pro", "annuel", 3)).toBe(39900);
    expect(mrrOf(39900, "annuel")).toBe(3325);
    const h = [
      { orgId: "a", status: "active", mrrCents: 3990, at: new Date("2026-01-10") },
      { orgId: "a", status: "canceled", mrrCents: 0, at: new Date("2026-03-05") },
      { orgId: "b", status: "past_due", mrrCents: 1990, at: new Date("2026-02-01") },
    ];
    expect(mrrAt(h, new Date("2026-02-28"))).toBe(5980);
    expect(mrrAt(h, new Date("2026-03-31"))).toBe(1990);
  });
  it("note la santé d'un compte", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    const base = { activeUsers30: 1, members: 1, docsMonth: 4, invoicesMonth: 2, interventionsMonth: 3, modules: ["clients", "devis", "factures"], createdAt: new Date("2026-10-01"), trialDaysLeft: null };
    expect(accountHealth({ ...base, lastLoginAt: new Date("2026-12-17") }, now).level).toBe("actif");
    expect(accountHealth({ ...base, lastLoginAt: new Date("2026-12-01") }, now)).toMatchObject({ level: "a_risque" });
    expect(accountHealth({ ...base, lastLoginAt: new Date("2026-12-15"), docsMonth: 0, interventionsMonth: 0 }, now).level).toBe("a_surveiller");
  });
  it("prépare les numéros WhatsApp, les modèles et l'import", () => {
    expect(whatsappNumber("0690 25 90 39")).toBe("590690259039");
    expect(whatsappNumber("06 12 34 56 78")).toBe("33612345678");
    expect(whatsappNumber("+596 696 11 22 33")).toBe("596696112233");
    expect(fillTemplate("Bonjour {contact}, essai : {lien}", { contact: "Jean Dupont", entreprise: "X", lien: "https://a" })).toBe("Bonjour Jean, essai : https://a");
    const csv = 'Entreprise;Téléphone;Commune;Gérant;Autre\n"Froid & Cie";0690 11 11 11;Le Gosier;Marc;x\nSans nom;;;;\n';
    const r = parseProspectCsv(csv);
    expect(r.mapped).toMatchObject({ company: "Entreprise", phone: "Téléphone", city: "Commune", contactName: "Gérant" });
    expect(r.unknown).toEqual(["Autre"]);
    expect(r.rows[0]).toMatchObject({ company: "Froid & Cie", phone: "0690 11 11 11", city: "Le Gosier" });
  });
  it("génère et vérifie les codes à 6 chiffres", () => {
    // Vecteur de la RFC 4226 (secret « 12345678901234567890 »)
    expect(hotp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 1)).toBe("287082");
    const s = generateSecret();
    expect(verifyTotp(s, totp(s))).toBe(true);
    expect(verifyTotp(s, totp(s, Date.now() - 30_000))).toBe(true);
    expect(verifyTotp(s, totp(s, Date.now() - 120_000))).toBe(false);
    expect(decryptSecret(encryptSecret(s))).toBe(s);
  });
});

describe("abonnements", () => {
  it("applique un abonnement Stripe, l'impayé et la résiliation", async () => {
    const sub = {
      id: "sub_test_1",
      object: "subscription",
      status: "active",
      customer: "cus_test_1",
      cancel_at_period_end: false,
      metadata: { orgId, planKey: "pro", cycle: "mensuel", users: "4" },
      items: { data: [{ quantity: 1, current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400, price: { unit_amount: 4690, recurring: { interval: "month" } } }] },
    } as unknown as Stripe.Subscription;
    const ev = (id: string, type: string, object: unknown) => ({ id, type, created: Math.floor(Date.now() / 1000), data: { object } }) as unknown as Stripe.Event;
    expect(await handleStripeEvent(ev("evt_1", "customer.subscription.created", sub))).toBe("ok");
    expect(await handleStripeEvent(ev("evt_1", "customer.subscription.created", sub))).toBe("deja_traite");
    let s = await orgSubscription(orgId);
    expect(s).toMatchObject({ provider: "stripe", status: "active", planKey: "pro", users: 4, amountCents: 4690, mrrCents: 4690, stripeCustomerId: "cus_test_1" });
    const db = await getDb();
    expect((await db.select({ plan: organizations.plan }).from(organizations).where(eq(organizations.id, orgId)))[0].plan).toBe("payant");

    const invoice = { id: "in_1", number: "CT-0001", amount_paid: 5089, amount_due: 5089, hosted_invoice_url: "https://invoice.stripe.com/x", parent: { subscription_details: { subscription: "sub_test_1" } } };
    await handleStripeEvent(ev("evt_2", "invoice.paid", invoice));
    await handleStripeEvent(ev("evt_3", "customer.subscription.updated", { ...sub, status: "past_due" }));
    s = await orgSubscription(orgId);
    expect(s?.status).toBe("past_due");
    expect(s?.pastDueSince).not.toBeNull();

    const today = localDate(TZ);
    let d = await saasDashboard(today);
    expect(d.mrr).toBe(4690);
    expect(d.unpaid[0]).toMatchObject({ orgId, status: "past_due" });
    expect(d.cash30).toBe(5089);

    await handleStripeEvent(ev("evt_4", "customer.subscription.deleted", { ...sub, status: "canceled" }));
    d = await saasDashboard(today);
    expect(d.mrr).toBe(0);
    expect(d.churn.count).toBe(1);
    const org = (await db.select({ plan: organizations.plan, end: organizations.trialEndsOn }).from(organizations).where(eq(organizations.id, orgId)))[0];
    expect(org.plan).toBe("essai");
    expect(org.end! <= addDays(today, 31)).toBe(true);
  });

  it("enregistre un abonnement manuel et un virement", async () => {
    const c = await signUp(signUpInput.parse({ orgName: "Clim Virement", fullName: "Rose", email: "gest-vir@test.fr", password: "motdepasse-solide", timezone: TZ }), { acceptedTerms: true });
    await setManualSubscription(adminUserId, c.orgId, { planKey: "expert", cycle: "annuel", users: 6, amountCents: null, note: "Tarif pionnier" });
    expect(await orgSubscription(c.orgId)).toMatchObject({ provider: "manuel", status: "active", amountCents: 79900, mrrCents: 6658 });
    await recordManualPayment(adminUserId, c.orgId, 95880, localDate(TZ), "Virement");
    const d = await saasDashboard(localDate(TZ));
    expect(d.mrr).toBe(6658);
    expect(d.byPlan[0]).toMatchObject({ planKey: "expert", count: 1 });
    await stopManualSubscription(adminUserId, c.orgId, "Fermeture");
    expect((await orgSubscription(c.orgId))?.status).toBe("canceled");
  });

  it("calcule la santé des comptes", async () => {
    const h = await orgsHealth([orgId]);
    expect(h.get(orgId)).toMatchObject({ members: 1, docsMonth: 0 });
    expect(["nouveau", "a_risque", "a_surveiller", "actif"]).toContain(h.get(orgId)!.level);
  });
});

describe("sécurité du gestionnaire", () => {
  it("active la double authentification, vérifie la session, codes de secours", async () => {
    const admin = { userId: adminUserId, role: "proprietaire" as const, tokenHash: hashToken(adminToken) };
    await expect(setTwoFactorRequired(admin, true)).rejects.toThrow(/Activez d'abord/);
    const { secret, qrSvg } = await beginTwoFactor(adminUserId);
    expect(qrSvg).toContain("<svg");
    await expect(confirmTwoFactor(admin, "000000")).rejects.toThrow(/Code incorrect/);
    const codes = await confirmTwoFactor(admin, totp(secret));
    expect(codes).toHaveLength(8);
    let s = await getSessionContext(adminToken);
    expect(s?.admin).toMatchObject({ role: "proprietaire", twoFactor: true, verified: true });

    const db = await getDb();
    await db.update(sessions).set({ adminVerifiedAt: null }).where(eq(sessions.tokenHash, admin.tokenHash));
    s = await getSessionContext(adminToken);
    expect(s?.admin?.verified).toBe(false);
    const r = await verifyAdminSession(admin, codes[0]);
    expect(r).toEqual({ usedRecovery: true, left: 7 });
    await expect(verifyAdminSession(admin, codes[0])).rejects.toThrow(/incorrect/);
    expect((await getSessionContext(adminToken))?.admin?.verified).toBe(true);
    await setTwoFactorRequired(admin, true);
  });

  it("gère les gestionnaires et leurs rôles", async () => {
    const admin = { userId: adminUserId, role: "proprietaire" as const, tokenHash: hashToken(adminToken) };
    await expect(addAdmin(admin, "personne@nulle-part.fr", "support")).rejects.toThrow(/Aucun compte/);
    await addAdmin(admin, "gest-client@test.fr", "support");
    const list = await listAdmins();
    const paul = list.find((a) => a.email === "gest-client@test.fr")!;
    expect(paul.role).toBe("support");
    await expect(addAdmin({ ...admin, userId: paul.id, role: "support" }, "gest-vir@test.fr", "support")).rejects.toThrow(/rôle/);
    await expect(setAdminRole(admin, adminUserId, "support")).rejects.toThrow(/au moins un propriétaire/);
    await setAdminRole(admin, paul.id, "finances");
    await removeAdmin(admin, paul.id);
    expect((await listAdmins()).some((a) => a.id === paul.id)).toBe(false);
  });
});

describe("prospection", () => {
  it("suit un prospect jusqu'au client signé", async () => {
    const today = localDate(TZ);
    const { id } = await saveProspect(adminUserId, {
      company: "Clim Client",
      contactName: "Paul Client",
      phone: "0690 12 34 56",
      email: "gest-client@test.fr",
      city: "Le Gosier",
      trade: "Climatisation",
      size: null,
      website: null,
      siren: null,
      source: "Salon",
      stage: "nouveau",
      priority: "haute",
      planKey: "pro",
      usersEstimate: 3,
      nextAction: "Appeler",
      nextActionOn: addDays(today, -1),
      notes: null,
    });
    await expect(
      saveProspect(adminUserId, { company: "Doublon", contactName: null, phone: "0690 12 34 56", email: null, city: null, trade: null, size: null, website: null, siren: null, source: null, stage: "nouveau", priority: null, planKey: null, usersEstimate: null, nextAction: null, nextActionOn: null, notes: null }),
    ).rejects.toThrow(/existe déjà/);
    let d = await prospectionDashboard(today);
    expect(d.late).toBe(1);
    expect(d.next?.id).toBe(id);
    await logProspectActivity(adminUserId, id, "appel", "Intéressé, démo jeudi", { action: "Démo", on: addDays(today, 2) });
    expect((await listProspects({ today, stage: "contacte" })).map((p) => p.id)).toContain(id);
    await moveProspect(adminUserId, id, "demo");
    await linkProspectOrg(adminUserId, id, orgId);
    const r = await importProspects(adminUserId, [{ company: "Froid Import", phone: "0690 99 99 99", city: "Baie-Mahault" }, { company: "Froid Import", city: "Baie-Mahault" }], "Annuaire");
    expect(r).toEqual({ created: 1, skipped: 1 });
    d = await prospectionDashboard(today);
    expect(d.funnel.find((f) => f.key === "nouveau")?.count).toBe(1);
  });
});
