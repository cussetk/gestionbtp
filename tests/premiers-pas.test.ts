/**
 * Prise en main : étapes détectées dans les données, carte du tableau de bord, e-mails
 * d'accompagnement de l'essai (un par jour au plus, jamais deux fois), désinscription, suivi gestionnaire.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { organizations } from "@/db/schema";
import { getSessionContext, signUp } from "@/server/auth";
import { setOrganizationStatus } from "@/server/admin";
import { createClient, type Ctx } from "@/server/clients";
import { getSettings, updateIdentity } from "@/server/settings";
import { finalizeDocument, saveDraft } from "@/server/documents";
import { acceptInvitation, createInvitation } from "@/server/team";
import {
  checkStopToken,
  getOnboarding,
  orgProgress,
  progressForOrgs,
  runOnboardingMails,
  setOnboardingHidden,
  stopOnboardingEmails,
  stopToken,
} from "@/server/onboarding";
import { buildProgress, dueMail, STEPS, trialDay } from "@/lib/onboarding";
import { onboardingMail } from "@/lib/onboarding-mail";
import { addDays, localDate } from "@/lib/dates";
import { vatNumberFromSiren } from "@/lib/company";
import type { Mail } from "@/server/mail";
import { acceptInvitationInput, clientInput, documentDraftInput, identityInput, invitationInput, signUpInput } from "@/lib/validation";

const admin = { userId: "", isPlatformAdmin: true };
const TZ = "America/Guadeloupe";
let owner: Ctx;
let orgId: string;

/** Instant où il est midi en Guadeloupe, `days` jours après aujourd'hui. */
function noonIn(days: number): Date {
  return new Date(`${addDays(localDate(TZ), days)}T16:00:00Z`);
}

beforeAll(async () => {
  vi.stubEnv("CRON_SECRET", "secret-de-test");
  const r = await signUp(
    signUpInput.parse({ orgName: "Clim Premiers Pas", fullName: "Marc Lebon", phone: "0690 10 20 30", email: "pp-owner@test.fr", password: "motdepasse-solide", timezone: TZ }),
    { acceptedTerms: true },
  );
  orgId = r.orgId;
  const s = (await getSessionContext(r.token))!;
  owner = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  admin.userId = s.userId;
}, 60_000);

afterEach(() => vi.restoreAllMocks());

describe("calculs", () => {
  it("avancement : prochaine étape dans l'ordre", () => {
    const p = buildProgress({ entreprise: { done: true, doneAt: null }, devis: { done: true, doneAt: "2026-12-01" } });
    expect(p).toMatchObject({ done: 2, total: STEPS.length, complete: false });
    expect(p.next?.key).toBe("clients");
  });
  it("jour de l'essai", () => {
    expect(trialDay("2026-12-25", "2026-12-11")).toBe(1);
    expect(trialDay("2026-12-25", "2026-12-13")).toBe(3);
    expect(trialDay("2026-12-25", "2026-12-25")).toBe(15);
  });
  it("un seul e-mail à la fois, les plus anciens sautés", () => {
    expect(dueMail(1, {}, { subscribed: false })).toEqual({ send: "j1", skip: [] });
    expect(dueMail(2, { j1: "x" }, { subscribed: false })).toEqual({ send: null, skip: [] });
    expect(dueMail(8, { j1: "x" }, { subscribed: false })).toEqual({ send: "j7", skip: ["j3"] });
    expect(dueMail(12, { j1: "x", j3: "x", j7: "x" }, { subscribed: true })).toEqual({ send: null, skip: ["j12"] });
    expect(dueMail(16, {}, { subscribed: false })).toEqual({ send: null, skip: [] });
  });
  it("le contenu suit l'avancement", () => {
    const ctx = { firstName: "Marc", orgName: "Clim <Test>", trialEndsOn: "2026-12-25", appUrl: "https://app.test", stopUrl: "https://app.test/stop" };
    const none = buildProgress({});
    const j1 = onboardingMail("j1", none, ctx);
    expect(j1.subject).toContain("3 premières étapes");
    expect(j1.html).toContain("https://app.test/reglages/entreprise");
    expect(j1.html).toContain("Clim &lt;Test&gt;");
    expect(j1.html).toContain("https://app.test/stop");
    expect(onboardingMail("j3", none, ctx).subject).toBe("Votre premier devis en 3 minutes");
    const withQuote = buildProgress({ devis: { done: true, doneAt: null } });
    expect(onboardingMail("j3", withQuote, ctx).subject).toContain("Premier devis fait");
    expect(onboardingMail("j7", withQuote, ctx).subject).toBe(`Mi-parcours : 1 étapes sur ${STEPS.length}`);
    const j12 = onboardingMail("j12", withQuote, { ...ctx, stopUrl: null });
    expect(j12.subject).toContain("25 décembre 2026");
    expect(j12.html).toContain("https://app.test/abonnement");
    expect(j12.html).toContain("répondez « stop »");
  });
});

describe("étapes détectées dans les données", () => {
  it("tout est à faire au départ", async () => {
    const p = await orgProgress(orgId);
    expect(p.done).toBe(0);
    expect(p.next?.key).toBe("entreprise");
  });

  it("se cochent toutes seules", async () => {
    await updateIdentity(
      owner,
      identityInput.parse({
        name: "Clim Premiers Pas",
        legalForm: "SARL",
        siret: "73282932000074",
        shareCapital: "5 000",
        registration: "RCS Pointe-à-Pitre 732 829 320",
        vatNumber: vatNumberFromSiren("732829320"),
        addressLine1: "ZI de Jarry",
        postalCode: "97122",
        city: "Baie-Mahault",
        phone: "0590 26 00 00",
        insurerName: "Assurances Caraïbes",
        insurancePolicy: "DEC-1",
        insuranceCoverage: "Guadeloupe",
      }),
    );
    const { id: clientId } = await createClient(owner, clientInput.parse({ type: "particulier", lastName: "Durand", addressLine1: "1 rue A", postalCode: "97122", city: "Baie-Mahault" }));
    let p = await orgProgress(orgId);
    expect(p.steps.filter((s) => s.done).map((s) => s.key)).toEqual(["entreprise", "clients"]);
    expect(p.steps.find((s) => s.key === "clients")!.doneAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const rate = (await getSettings(owner)).taxRates.find((r) => r.active)!.id;
    const { id } = await saveDraft(
      owner,
      documentDraftInput.parse({
        id: crypto.randomUUID(),
        type: "devis",
        clientId,
        lines: [{ kind: "article", designation: "Split", quantityX1000: 1000, unit: "u", unitPriceCents: 100000, discountBp: 0, taxRateId: rate }],
      }),
    );
    p = await orgProgress(orgId);
    expect(p.steps.find((s) => s.key === "devis")!.done).toBe(false); // un brouillon ne compte pas
    await finalizeDocument(owner, id);
    p = await orgProgress(orgId);
    expect(p.steps.find((s) => s.key === "devis")!.done).toBe(true);
    expect(p.next?.key).toBe("prix");

    await createInvitation(owner, invitationInput.parse({ fullName: "Tech", email: "pp-tech@test.fr", permissions: ["clients.voir"] }));
    p = await orgProgress(orgId);
    expect(p.steps.find((s) => s.key === "equipe")!.done).toBe(true);
  });

  it("la carte est réservée à qui gère l'entreprise, et se masque", async () => {
    const inv = await createInvitation(owner, invitationInput.parse({ fullName: "Tech2", email: "pp-tech2@test.fr", permissions: ["clients.voir"] }));
    const t = (await getSessionContext((await acceptInvitation(acceptInvitationInput.parse({ token: inv.token, fullName: "Tech2", password: "motdepasse-tech" }))).token))!;
    expect(await getOnboarding({ orgId: t.orgId, userId: t.userId, permissions: t.permissions })).toBeNull();
    expect((await getOnboarding(owner))!.hidden).toBe(false);
    await setOnboardingHidden(owner, true);
    expect((await getOnboarding(owner))!.hidden).toBe(true);
    await setOnboardingHidden(owner, false);
  });
});

describe("e-mails d'accompagnement", () => {
  const sent: Mail[] = [];
  const send = async (m: Mail) => {
    sent.push(m);
    return true;
  };

  it("rien tant que l'essai n'a pas démarré", async () => {
    const r = await runOnboardingMails({ appUrl: "https://app.test", send, now: noonIn(0) });
    expect(r.sent.find((s) => s.org === "Clim Premiers Pas")).toBeUndefined();
  });

  it("J1 à la validation, une seule fois", async () => {
    await setOrganizationStatus(admin, orgId, "active");
    let r = await runOnboardingMails({ appUrl: "https://app.test", send, now: noonIn(0), orgId });
    expect(r.sent).toEqual([{ org: "Clim Premiers Pas", mail: "j1" }]);
    expect(sent.at(-1)).toMatchObject({ to: "pp-owner@test.fr", subject: "Bienvenue sur ClimTerrain : vos 3 premières étapes" });
    expect(sent.at(-1)!.html).toContain(`https://app.test/conseils/arreter?o=${orgId}&amp;t=`);
    r = await runOnboardingMails({ appUrl: "https://app.test", send, now: noonIn(1), orgId });
    expect(r.sent).toEqual([]);
  });

  it("le cron a raté des jours : un seul e-mail, le plus récent", async () => {
    const r = await runOnboardingMails({ appUrl: "https://app.test", send, now: noonIn(7), orgId });
    expect(r.sent).toEqual([{ org: "Clim Premiers Pas", mail: "j7" }]);
    expect(sent.at(-1)!.subject).toMatch(/^Mi-parcours : \d+ étapes sur 10$/);
    const [o] = await (await getDb()).select({ e: organizations.onboardingEmails }).from(organizations).where(eq(organizations.id, orgId));
    expect(Object.keys(o.e).sort()).toEqual(["j1", "j3", "j7"]);
    expect(o.e.j3).toMatch(/^saute:/);
  });

  it("un envoi raté est retenté le lendemain", async () => {
    const r = await runOnboardingMails({ appUrl: "https://app.test", send: async () => false, now: noonIn(11), orgId });
    expect(r).toMatchObject({ sent: [], failed: 1 });
    const again = await runOnboardingMails({ appUrl: "https://app.test", send, now: noonIn(12), orgId });
    expect(again.sent).toEqual([{ org: "Clim Premiers Pas", mail: "j12" }]);
  });

  it("désinscription par lien signé", async () => {
    const token = stopToken(orgId)!;
    expect(checkStopToken(orgId, token)).toBe(true);
    expect(await stopOnboardingEmails(orgId, "faux")).toBeNull();
    expect(await stopOnboardingEmails(orgId, token)).toEqual({ name: "Clim Premiers Pas" });
    await (await getDb()).update(organizations).set({ onboardingEmails: {} }).where(eq(organizations.id, orgId));
    const r = await runOnboardingMails({ appUrl: "https://app.test", send, now: noonIn(1), orgId });
    expect(r.checked).toBe(0);
  });
});

describe("suivi du gestionnaire", () => {
  it("avancement de plusieurs entreprises", async () => {
    const m = await progressForOrgs([orgId]);
    expect(m.get(orgId)).toMatchObject({ total: 10, nextKey: "prix" });
    expect(m.get(orgId)!.done).toBeGreaterThanOrEqual(4);
  });
});
