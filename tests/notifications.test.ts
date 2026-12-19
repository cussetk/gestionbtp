/**
 * Notifications : règles (canaux, heures calmes), création sans doublon, envoi sur le
 * téléphone, déclencheurs (interventions, congés, devis signé) et tâche du soir.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { notifications, users } from "@/db/schema";
import { getSessionContext, signUp } from "@/server/auth";
import { createClient, type Ctx } from "@/server/clients";
import { createEmployee } from "@/server/team";
import { cancelIntervention, saveIntervention } from "@/server/interventions";
import { createLeave, decideLeave } from "@/server/hr";
import { setOrganizationStatus } from "@/server/admin";
import { setPushSenderForTests } from "@/server/push";
import {
  deliver,
  listNotifications,
  markAllRead,
  notify,
  openNotification,
  runDailyNotifications,
  saveNotificationPrefs,
  savePushSubscription,
  unreadCount,
  userDevices,
} from "@/server/notifications";
import { channelEnabled, inQuietHours, typesFor } from "@/lib/notifications";
import { addDays, localDate, zonedToUtc } from "@/lib/dates";
import { clientInput, employeeCreateInput, interventionInput, leaveInput, signUpInput } from "@/lib/validation";

const TZ = "America/Guadeloupe";
let owner: Ctx;
let tech: Ctx;
let clientId: string;
const sent: { endpoint: string; payload: { title: string; url: string } }[] = [];

beforeAll(async () => {
  setPushSenderForTests(async (sub, payload) => {
    if (sub.endpoint.includes("perime")) throw Object.assign(new Error("Gone"), { statusCode: 410 });
    sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
    return { statusCode: 201 };
  });
  const { token, orgId } = await signUp(signUpInput.parse({ orgName: "Clim Notif", fullName: "Patron Notif", email: "notif-patron@test.fr", password: "motdepasse-solide", timezone: TZ }), { acceptedTerms: true });
  const s = (await getSessionContext(token))!;
  owner = { orgId: s.orgId, userId: s.userId, permissions: s.permissions };
  const db = await getDb();
  const [admin] = await db.select().from(users).where(eq(users.id, s.userId));
  await db.update(users).set({ isPlatformAdmin: true }).where(eq(users.id, admin.id));
  await setOrganizationStatus({ userId: s.userId, isPlatformAdmin: true }, orgId, "active");
  const e = await createEmployee(
    owner,
    employeeCreateInput.parse({ fullName: "Tom Technicien", email: "notif-tech@test.fr", position: "Technicien", hiredOn: "2025-01-01", access: "on", permissions: ["interventions.realiser"] }),
  );
  tech = { orgId: owner.orgId, userId: e.userId, permissions: ["interventions.realiser"] };
  clientId = (await createClient(owner, clientInput.parse({ type: "particulier", lastName: "Durand", addressLine1: "2 rue du Port", postalCode: "97110", city: "Pointe-à-Pitre", createSiteFromAddress: "on" }))).id;
}, 60_000);

afterAll(() => setPushSenderForTests(null));

describe("règles", () => {
  it("canaux par défaut et choix de la personne", () => {
    expect(channelEnabled({}, "devis_signe", "email")).toBe(true);
    expect(channelEnabled({}, "intervention_assignee", "email")).toBe(false);
    expect(channelEnabled({ types: { devis_signe: { email: false } } }, "devis_signe", "email")).toBe(false);
    expect(channelEnabled({ types: { devis_signe: { email: false } } }, "devis_signe", "push")).toBe(true);
  });
  it("heures calmes, y compris après minuit", () => {
    const at = (h: number) => zonedToUtc(`2026-12-19T${String(h).padStart(2, "0")}:30`, TZ);
    expect(inQuietHours({}, at(22), TZ)).toBe(true);
    expect(inQuietHours({}, at(6), TZ)).toBe(true);
    expect(inQuietHours({}, at(7), TZ)).toBe(false);
    expect(inQuietHours({ quiet: null }, at(23), TZ)).toBe(false);
    expect(inQuietHours({ quiet: { from: 12, to: 14 } }, at(13), TZ)).toBe(true);
  });
  it("ne propose que les alertes qui concernent la personne", () => {
    const keys = (p: string[], admin = false) => typesFor({ permissions: p, adminRole: admin ? () => true : null }).map((t) => t.key);
    expect(keys(["interventions.realiser"])).toEqual(["intervention_assignee", "intervention_modifiee", "demain", "conge_decision", "annonce_service", "annonce_nouveaute", "annonce_partenaire", "annonce_information"]);
    expect(keys(["factures.voir", "devis.voir"])).toContain("facture_retard");
    expect(keys([], true)).toContain("admin_paiement");
  });
});

describe("création et envoi", () => {
  it("crée sans doublon, n'envoie pas à l'auteur, et respecte les heures calmes", async () => {
    await savePushSubscription(tech.userId, { endpoint: "https://push.test/tom-1", keys: { p256dh: "k", auth: "a" } }, "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)");
    await savePushSubscription(tech.userId, { endpoint: "https://push.test/perime", keys: { p256dh: "k", auth: "a" } }, "Android");
    expect((await userDevices(tech.userId)).map((d) => d.device).sort()).toEqual(["Android", "iPhone"]);
    sent.length = 0;
    const input = { type: "intervention_assignee", orgId: owner.orgId, to: [tech.userId, owner.userId], exclude: owner.userId, title: "Essai", url: "/planning", dedupeKey: "essai:1" };
    const rows = await notify(input);
    expect(rows.map((r) => r.userId)).toEqual([tech.userId]);
    expect(await notify(input)).toEqual([]);
    // Envoi immédiat hors requête ; l'appareil périmé est oublié.
    const night = zonedToUtc("2026-12-19T23:00", TZ);
    const day = zonedToUtc("2026-12-19T10:00", TZ);
    sent.length = 0;
    await deliver(rows, night);
    expect(sent).toHaveLength(0);
    await deliver(rows, day);
    expect(sent.map((s) => s.endpoint)).toEqual(["https://push.test/tom-1"]);
    expect(sent[0].payload.url).toBe(`/n/${rows[0].id}`);
    expect((await userDevices(tech.userId)).map((d) => d.device)).toEqual(["iPhone"]);
    // Plus rien sur le téléphone si la personne le coupe.
    await saveNotificationPrefs(tech.userId, { types: { intervention_assignee: { push: false } }, quiet: null });
    sent.length = 0;
    await deliver(rows, day);
    expect(sent).toHaveLength(0);
    await saveNotificationPrefs(tech.userId, { quiet: null });
  });

  it("lecture : compteur, ouverture, tout marquer comme lu", async () => {
    const n = await unreadCount(tech.userId, owner.orgId);
    expect(n).toBeGreaterThan(0);
    const [first] = await listNotifications(tech.userId, owner.orgId);
    expect(await openNotification(owner.userId, first.id)).toBeNull();
    expect(await openNotification(tech.userId, first.id)).toBe(first.url);
    expect(await unreadCount(tech.userId, owner.orgId)).toBe(n - 1);
    await markAllRead(tech.userId, owner.orgId);
    expect(await unreadCount(tech.userId, owner.orgId)).toBe(0);
  });
});

describe("déclencheurs", () => {
  it("intervention affectée, déplacée, annulée", async () => {
    const id = crypto.randomUUID();
    const today = localDate(TZ);
    const tomorrow = addDays(today, 1);
    sent.length = 0;
    await saveIntervention(owner, interventionInput.parse({ id, clientId, type: "depannage", title: "Clim en panne", start: `${tomorrow}T09:00`, durationMinutes: 60, technicianIds: [tech.userId] }));
    let list = await listNotifications(tech.userId, owner.orgId, { unread: true });
    expect(list[0]).toMatchObject({ type: "intervention_assignee", url: `/interventions/${id}` });
    expect(list[0].title).toContain("DURAND");
    expect(list[0].body).toMatch(/9:00|09:00/);
    expect(sent.some((s) => s.payload.title.startsWith("Nouvelle intervention"))).toBe(true);
    // Même enregistrement sans changement : pas de nouvelle alerte.
    await saveIntervention(owner, interventionInput.parse({ id, clientId, type: "depannage", title: "Clim en panne", start: `${tomorrow}T09:00`, durationMinutes: 60, technicianIds: [tech.userId] }));
    expect(await listNotifications(tech.userId, owner.orgId, { unread: true })).toHaveLength(1);
    await saveIntervention(owner, interventionInput.parse({ id, clientId, type: "depannage", title: "Clim en panne", start: `${tomorrow}T14:00`, durationMinutes: 60, technicianIds: [tech.userId] }));
    list = await listNotifications(tech.userId, owner.orgId, { unread: true });
    expect(list[0]).toMatchObject({ type: "intervention_modifiee" });
    expect(list[0].body).toMatch(/14:00/);

    // Tâche du soir : « Demain : 1 intervention », une seule fois.
    const evening = zonedToUtc(`${today}T18:10`, TZ);
    await runDailyNotifications(evening);
    await runDailyNotifications(evening);
    const demain = (await listNotifications(tech.userId, owner.orgId)).filter((n) => n.type === "demain");
    expect(demain).toHaveLength(1);
    expect(demain[0].title).toBe("Demain : 1 intervention");
    // En pleine nuit, la tâche ne traite pas l'entreprise.
    expect((await runDailyNotifications(zonedToUtc(`${today}T03:00`, TZ))).orgs).toBe(0);

    await cancelIntervention(owner, id);
    list = await listNotifications(tech.userId, owner.orgId, { unread: true });
    expect(list[0].title).toMatch(/^Intervention annulée/);
  });

  it("congé demandé puis accepté", async () => {
    const start = addDays(localDate(TZ), 40);
    const { id } = await createLeave(tech, leaveInput.parse({ kind: "conges_payes", startOn: start, endOn: addDays(start, 4) }));
    const forOwner = await listNotifications(owner.userId, owner.orgId, { unread: true });
    expect(forOwner[0]).toMatchObject({ type: "conge_demande", url: `/equipe/${tech.userId}?onglet=conges` });
    expect(forOwner[0].title).toBe("Demande de congé : Tom Technicien");
    await decideLeave(owner, id, true);
    const forTech = await listNotifications(tech.userId, owner.orgId, { unread: true });
    expect(forTech[0]).toMatchObject({ type: "conge_decision", title: "Congé accepté", url: "/mon-espace" });
  });

  it("gestionnaire : nouvelle inscription", async () => {
    const { notifyNewSignup } = await import("@/server/notify");
    const c = await signUp(signUpInput.parse({ orgName: "Froid Nouveau", fullName: "Lucie", email: "notif-nouveau@test.fr", password: "motdepasse-solide", timezone: TZ }), { acceptedTerms: true });
    await notifyNewSignup(c.orgId, "http://localhost");
    const db = await getDb();
    const rows = await db.select().from(notifications).where(eq(notifications.userId, owner.userId));
    expect(rows.find((r) => r.type === "admin_inscription")).toMatchObject({ orgId: null, url: `/admin/${c.orgId}`, title: "Nouvelle demande d'essai : Froid Nouveau" });
  });
});
