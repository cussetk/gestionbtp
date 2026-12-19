/**
 * Ciblage (segments), annonces (envoi, programmation, bandeau, retrait, désinscription) et
 * trophées, sur l'espace de démo rendu « payant » et un espace martiniquais en essai.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { documents, organizations, users } from "@/db/schema";
import { getSessionContext, signIn, signUp } from "@/server/auth";
import { setOrganizationStatus } from "@/server/admin";
import { createDemoSpace } from "@/server/demo";
import { setManualSubscription } from "@/server/billing";
import { orgFacts, previewSegment, resolveSegment, saveSegment, listSegments } from "@/server/segments";
import {
  activeBanners,
  announcementStats,
  retractAnnouncement,
  runDueAnnouncements,
  saveAnnouncement,
  scheduleAnnouncement,
  sendAnnouncement,
  unsubscribePartners,
  unsubscribeToken,
  type AnnouncementInput,
} from "@/server/announcements";
import { getNotificationPrefs, listNotifications, openNotification } from "@/server/notifications";
import { evaluateTrophies, orgTrophies } from "@/server/trophies";
import { cleanCriteria, describeCriteria, territoryOf } from "@/lib/segments";
import { caProgress } from "@/lib/trophies";
import { localDate } from "@/lib/dates";
import { signUpInput } from "@/lib/validation";

let adminId: string;
let demoOrg: string;
let demoOwner: string;
let mqOrg: string;
let mqOwner: string;

const base = (over: Partial<AnnouncementInput> = {}): AnnouncementInput => ({
  kind: "nouveaute",
  title: "Nouveau : le module RH",
  body: "Gérez les congés et les documents de vos salariés.",
  url: "/equipe",
  linkLabel: "Découvrir",
  criteria: {},
  segmentId: null,
  push: true,
  email: false,
  urgent: false,
  scheduledAt: null,
  bannerFrom: null,
  bannerTo: null,
  ...over,
});

beforeAll(async () => {
  const a = await signUp(signUpInput.parse({ orgName: "Plateforme Annonces", fullName: "Kévin Gestion", email: "annonces-admin@test.fr", password: "motdepasse-solide" }), { acceptedTerms: true });
  adminId = (await getSessionContext(a.token))!.userId;
  const db = await getDb();
  await db.update(users).set({ isPlatformAdmin: true }).where(eq(users.id, adminId));
  ({ orgId: demoOrg } = await createDemoSpace({ userId: adminId, isPlatformAdmin: true }, { fullName: "Patron Démo", email: "annonces-demo@test.fr", password: "motdepasse-demo" }));
  demoOwner = (await getSessionContext((await signIn("annonces-demo@test.fr", "motdepasse-demo")).token))!.userId;
  // L'espace de démo devient un vrai client payant pour ces tests.
  await db.update(organizations).set({ plan: "payant" }).where(eq(organizations.id, demoOrg));
  await setManualSubscription(adminId, demoOrg, { planKey: "pro", cycle: "mensuel", users: 3, amountCents: null, note: null });
  const m = await signUp(signUpInput.parse({ orgName: "Froid Madinina", fullName: "Joël Martiniquais", email: "annonces-mq@test.fr", password: "motdepasse-solide", timezone: "America/Martinique" }), { acceptedTerms: true });
  mqOrg = m.orgId;
  mqOwner = (await getSessionContext(m.token))!.userId;
  await setOrganizationStatus({ userId: adminId, isPlatformAdmin: true }, mqOrg, "active");
}, 180_000);

describe("ciblage", () => {
  it("territoire, nettoyage et résumé des critères", () => {
    expect(territoryOf("America/Guadeloupe", "97122")).toBe("guadeloupe");
    expect(territoryOf("Europe/Paris", "97200")).toBe("martinique");
    expect(territoryOf("America/Guadeloupe", "97150")).toBe("st_martin_barth");
    expect(territoryOf("Europe/Paris", "69003")).toBe("metropole");
    expect(territoryOf("Indian/Reunion", null)).toBe("reunion");
    expect(cleanCriteria({ statuses: ["payant", "bidon"], postalCodes: ["971", "abc"], inactiveDaysMin: "", onlyOrgs: ["pas-un-id"] })).toEqual({ statuses: ["payant"], postalCodes: ["971"] });
    expect(describeCriteria({})).toEqual(["Tous les comptes actifs (hors démo)"]);
    expect(describeCriteria({ territories: ["martinique"], modulesNotUsed: ["rh"] })).toEqual(["Martinique", "N'utilise pas RH (documents, congés)"]);
  });

  it("faits par entreprise et segments", async () => {
    const facts = await orgFacts();
    const demo = facts.find((o) => o.id === demoOrg)!;
    const mq = facts.find((o) => o.id === mqOrg)!;
    expect(demo.territory).toBe("guadeloupe");
    expect([...demo.statuses]).toContain("payant");
    expect(demo.brands.length).toBeGreaterThan(0);
    expect(demo.modules.has("devis")).toBe(true);
    expect(mq.territory).toBe("martinique");
    expect([...mq.statuses]).toEqual(["essai"]);
    expect(mq.modules.size).toBe(0);

    const ids = async (c: object) => (await resolveSegment(c)).orgs.map((o) => o.id).filter((id) => id === demoOrg || id === mqOrg).sort();
    expect(await ids({ territories: ["martinique"] })).toEqual([mqOrg]);
    expect(await ids({ statuses: ["payant"], plans: ["pro"] })).toEqual([demoOrg]);
    expect(await ids({ brands: [demo.brands[0].toLowerCase()] })).toEqual([demoOrg]);
    expect(await ids({ modulesNotUsed: ["devis"] })).toEqual([mqOrg]);
    expect(await ids({ territories: ["martinique"], includeOrgs: [demoOrg] })).toEqual([demoOrg, mqOrg].sort());
    expect(await ids({ excludeOrgs: [demoOrg] })).not.toContain(demoOrg);

    const owners = await resolveSegment({ onlyOrgs: [demoOrg], roles: ["proprietaire"] });
    expect(owners.people.map((p) => p.userId)).toEqual([demoOwner]);
    const p = await previewSegment({ onlyOrgs: [demoOrg, mqOrg] });
    expect(p.orgs).toBe(2);
    expect(p.people).toBe((await resolveSegment({ onlyOrgs: [demoOrg, mqOrg] })).people.length);
    expect(p.people).toBeGreaterThan(2);

    const { id } = await saveSegment(adminId, { name: "Martinique en essai", criteria: { territories: ["martinique"], statuses: ["essai"] } });
    expect((await listSegments()).find((s) => s.id === id)?.criteria).toEqual({ statuses: ["essai"], territories: ["martinique"] });
  });
});

describe("annonces", () => {
  it("envoi une seule fois, suivi, ouverture, retrait", async () => {
    const { id } = await saveAnnouncement(adminId, base({ criteria: { onlyOrgs: [demoOrg, mqOrg], roles: ["proprietaire"] } }));
    const r = await sendAnnouncement(adminId, id);
    expect(r.recipients).toBe(2);
    await expect(sendAnnouncement(adminId, id)).rejects.toThrow(/déjà envoyée/);
    const [n] = (await listNotifications(mqOwner, mqOrg)).filter((x) => x.announcementId === id);
    expect(n).toMatchObject({ type: "annonce_nouveaute", title: "Nouveau : le module RH", url: "/equipe" });
    expect(await openNotification(mqOwner, n.id)).toBe("/equipe");
    expect((await announcementStats([id])).get(id)).toMatchObject({ sent: 2, read: 1, clicked: 1 });
    await retractAnnouncement(adminId, id);
    expect((await listNotifications(mqOwner, mqOrg)).some((x) => x.announcementId === id)).toBe(false);
  });

  it("bandeau de maintenance et envoi programmé", async () => {
    const now = new Date();
    const { id } = await saveAnnouncement(
      adminId,
      base({ kind: "service", title: "Maintenance dimanche 2 h", body: "L'appli sera indisponible de 2 h à 4 h.", url: null, urgent: true, criteria: { onlyOrgs: [mqOrg] }, bannerFrom: new Date(now.getTime() - 3600_000), bannerTo: new Date(now.getTime() + 86_400_000) }),
    );
    await scheduleAnnouncement(id, new Date(now.getTime() - 1000));
    expect(await activeBanners(mqOwner)).toEqual([]);
    expect(await runDueAnnouncements()).toBe(1);
    expect(await runDueAnnouncements()).toBe(0);
    const banners = await activeBanners(mqOwner);
    expect(banners.map((b) => b.title)).toEqual(["Maintenance dimanche 2 h"]);
    expect(await activeBanners(demoOwner)).toEqual([]);
    await expect(saveAnnouncement(adminId, base({ urgent: true }))).rejects.toThrow(/service/);
    await expect(saveAnnouncement(adminId, base({ url: "javascript:alert(1)" }))).rejects.toThrow(/lien/);
  });

  it("désinscription des offres partenaires par lien signé", async () => {
    const t = unsubscribeToken(mqOwner);
    expect(await unsubscribePartners(`${t.slice(0, -2)}xx`)).toBe(false);
    expect(await unsubscribePartners(t)).toBe(true);
    expect((await getNotificationPrefs(mqOwner)).types?.annonce_partenaire?.email).toBe(false);
  });
});

describe("trophées", () => {
  it("palier de chiffre d'affaires : attribué une fois, alerte au patron", async () => {
    expect(caProgress(1_500_000)).toMatchObject({ reached: { key: "ca_10k" }, next: { key: "ca_25k" } });
    expect(caProgress(1_500_000).ratio).toBeCloseTo(1 / 3, 2);
    const db = await getDb();
    const today = localDate("America/Guadeloupe");
    const [inv] = await db
      .select({ id: documents.id })
      .from(documents)
      .where(and(eq(documents.orgId, demoOrg), eq(documents.type, "facture"), sql`${documents.status} <> 'brouillon'`))
      .limit(1);
    await db.update(documents).set({ issueDate: today, totalHtCents: 3_000_000 }).where(eq(documents.id, inv.id));
    const added = await evaluateTrophies(demoOrg, "America/Guadeloupe");
    expect(added.map((t) => t.key)).toEqual(expect.arrayContaining(["ca_10k", "ca_25k"]));
    expect(await evaluateTrophies(demoOrg, "America/Guadeloupe")).toEqual([]);
    expect((await orgTrophies(demoOrg)).some((t) => t.key === "ca_25k" && t.year === Number(today.slice(0, 4)))).toBe(true);
    const notes = (await listNotifications(demoOwner, demoOrg)).filter((n) => n.type === "trophee");
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toMatch(/^Nouveau trophée/);
    // Le palier devient un critère de ciblage.
    expect((await resolveSegment({ trophies: ["ca_25k"] })).orgs.map((o) => o.id)).toContain(demoOrg);
  });
});
