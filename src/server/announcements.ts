/**
 * Annonces du gestionnaire : rédaction, ciblage, envoi immédiat ou programmé, bandeau,
 * suivi (reçues, lues, ouvertes), retrait, désinscription des offres partenaires.
 */
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { announcements, notifications, users } from "@/db/schema";
import { cleanCriteria, type SegmentCriteria } from "@/lib/segments";
import type { NotificationPrefs } from "@/lib/notifications";
import { deliver, logAdminSafe, safely } from "./notifications";
import { resolveSegment } from "./segments";
import { pushToUsers } from "./push";

export const ANNOUNCEMENT_KINDS = {
  service: { label: "Service", hint: "Maintenance, incident, information importante" },
  nouveaute: { label: "Nouveauté", hint: "Nouveau module, amélioration" },
  partenaire: { label: "Partenaire", hint: "Offre d'un fournisseur ou fabricant" },
  information: { label: "Information", hint: "Actualité utile au métier" },
} as const;
export type AnnouncementKind = keyof typeof ANNOUNCEMENT_KINDS;

export class AnnouncementError extends Error {
  constructor(
    message: string,
    public field?: string,
  ) {
    super(message);
  }
}

export type AnnouncementInput = {
  kind: AnnouncementKind;
  title: string;
  body: string;
  url: string | null;
  linkLabel: string | null;
  criteria: SegmentCriteria;
  segmentId: string | null;
  push: boolean;
  email: boolean;
  urgent: boolean;
  scheduledAt: Date | null;
  bannerFrom: Date | null;
  bannerTo: Date | null;
};

function check(input: AnnouncementInput) {
  if (!input.title.trim()) throw new AnnouncementError("Indiquez un titre.", "title");
  if (input.title.length > 120) throw new AnnouncementError("Titre trop long (120 caractères au plus).", "title");
  if (!input.body.trim()) throw new AnnouncementError("Écrivez le message.", "body");
  if (input.body.length > 2000) throw new AnnouncementError("Message trop long (2 000 caractères au plus).", "body");
  if (input.url && !/^(\/(?!\/)|https:\/\/)/.test(input.url)) throw new AnnouncementError("Le lien doit commencer par / (page de l'appli) ou https://", "url");
  if ((input.bannerFrom && !input.bannerTo) || (!input.bannerFrom && input.bannerTo)) throw new AnnouncementError("Indiquez le début et la fin du bandeau.", "bannerTo");
  if (input.bannerFrom && input.bannerTo && input.bannerTo <= input.bannerFrom) throw new AnnouncementError("La fin du bandeau doit venir après le début.", "bannerTo");
  if (input.urgent && input.kind !== "service") throw new AnnouncementError("Seuls les messages de service peuvent être urgents.", "urgent");
}

export async function saveAnnouncement(adminUserId: string, input: AnnouncementInput, id?: string): Promise<{ id: string }> {
  check(input);
  const db = await getDb();
  const values = {
    kind: input.kind,
    title: input.title.trim(),
    body: input.body.trim(),
    url: input.url?.trim() || null,
    linkLabel: input.linkLabel?.trim() || null,
    criteria: cleanCriteria(input.criteria),
    segmentId: input.segmentId,
    push: input.push,
    email: input.email,
    urgent: input.urgent,
    scheduledAt: input.scheduledAt,
    bannerFrom: input.bannerFrom,
    bannerTo: input.bannerTo,
    updatedAt: new Date(),
  };
  if (id) {
    const [a] = await db.select({ status: announcements.status }).from(announcements).where(eq(announcements.id, id));
    if (!a) throw new AnnouncementError("Annonce introuvable.");
    if (a.status !== "brouillon" && a.status !== "programmee") {
      // Déjà envoyée : seul le bandeau peut encore changer.
      await db.update(announcements).set({ bannerFrom: input.bannerFrom, bannerTo: input.bannerTo, updatedAt: new Date() }).where(eq(announcements.id, id));
      return { id };
    }
    await db.update(announcements).set({ ...values, status: "brouillon" }).where(eq(announcements.id, id));
    return { id };
  }
  const [a] = await db
    .insert(announcements)
    .values({ ...values, createdBy: adminUserId })
    .returning({ id: announcements.id });
  return a;
}

export async function getAnnouncement(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = await getDb();
  const [a] = await db.select().from(announcements).where(eq(announcements.id, id));
  return a ?? null;
}

export async function listAnnouncements() {
  const db = await getDb();
  const list = await db.select().from(announcements).orderBy(desc(announcements.createdAt)).limit(200);
  const stats = await announcementStats(list.map((a) => a.id));
  return list.map((a) => ({ ...a, stats: stats.get(a.id) ?? { sent: 0, read: 0, clicked: 0, pushed: 0, emailed: 0 } }));
}

export async function announcementStats(ids: string[]) {
  const out = new Map<string, { sent: number; read: number; clicked: number; pushed: number; emailed: number }>();
  if (ids.length === 0) return out;
  const db = await getDb();
  const rows = await db
    .select({
      id: notifications.announcementId,
      sent: sql<number>`count(*)::int`,
      read: sql<number>`count(${notifications.readAt})::int`,
      clicked: sql<number>`count(${notifications.clickedAt})::int`,
      pushed: sql<number>`count(${notifications.pushedAt})::int`,
      emailed: sql<number>`count(${notifications.emailedAt})::int`,
    })
    .from(notifications)
    .where(inArray(notifications.announcementId, ids))
    .groupBy(notifications.announcementId);
  for (const r of rows) out.set(r.id!, { sent: r.sent, read: r.read, clicked: r.clicked, pushed: r.pushed, emailed: r.emailed });
  return out;
}

/** Essai : à soi seul, sur le téléphone, avec l'aperçu exact. */
export async function sendAnnouncementTest(adminUserId: string, id: string): Promise<{ pushed: boolean }> {
  const a = await getAnnouncement(id);
  if (!a) throw new AnnouncementError("Annonce introuvable.");
  const reached = await pushToUsers([adminUserId], { title: `[Essai] ${a.title}`, body: a.body.slice(0, 180), url: a.url ?? "/notifications", tag: `annonce-essai-${a.id}` });
  return { pushed: reached.size > 0 };
}

/** Envoi : une notification par personne visée (sans doublon), puis téléphone et e-mail. */
export async function sendAnnouncement(adminUserId: string, id: string, now = new Date()): Promise<{ recipients: number }> {
  const db = await getDb();
  // Réservation atomique : un seul envoi, même si deux passages tombent en même temps.
  const [a] = await db
    .update(announcements)
    .set({ status: "envoi", updatedAt: new Date() })
    .where(and(eq(announcements.id, id), inArray(announcements.status, ["brouillon", "programmee"])))
    .returning();
  if (!a) throw new AnnouncementError("Cette annonce est déjà envoyée.");
  try {
    const { people } = await resolveSegment(a.criteria, now);
    const type = `annonce_${a.kind}`;
    const seen = new Set<string>();
    const values = people
      .filter((p) => (seen.has(p.userId) ? false : (seen.add(p.userId), true)))
      .map((p) => ({ userId: p.userId, orgId: p.orgId, type, title: a.title, body: a.body.slice(0, 500), url: a.url, dedupeKey: `annonce:${a.id}`, announcementId: a.id }));
    const rows: (typeof notifications.$inferSelect)[] = [];
    for (let i = 0; i < values.length; i += 500) {
      rows.push(...(await db.insert(notifications).values(values.slice(i, i + 500)).onConflictDoNothing().returning()));
    }
    await db.update(announcements).set({ status: "envoyee", sentAt: new Date(), recipients: rows.length }).where(eq(announcements.id, a.id));
    await logAdminSafe(adminUserId, null, "annonce_envoyee", `${a.title} · ${rows.length} personne${rows.length > 1 ? "s" : ""}`);
    // Canaux choisis pour cette annonce, dans les limites des choix de chacun.
    await safely(() => deliver(rows, now, { push: a.push, email: a.email, ignoreQuiet: a.urgent, unsubscribe: a.kind === "partenaire" }));
    return { recipients: rows.length };
  } catch (e) {
    await db.update(announcements).set({ status: a.status }).where(eq(announcements.id, a.id));
    throw e;
  }
}

export async function scheduleAnnouncement(id: string, at: Date): Promise<void> {
  const db = await getDb();
  const [a] = await db
    .update(announcements)
    .set({ status: "programmee", scheduledAt: at, updatedAt: new Date() })
    .where(and(eq(announcements.id, id), inArray(announcements.status, ["brouillon", "programmee"])))
    .returning({ id: announcements.id });
  if (!a) throw new AnnouncementError("Cette annonce est déjà envoyée.");
}

export async function unscheduleAnnouncement(id: string): Promise<void> {
  const db = await getDb();
  await db.update(announcements).set({ status: "brouillon", updatedAt: new Date() }).where(and(eq(announcements.id, id), eq(announcements.status, "programmee")));
}

/** Retrait : l'annonce disparaît des cloches (et son bandeau). */
export async function retractAnnouncement(adminUserId: string, id: string): Promise<void> {
  const db = await getDb();
  const [a] = await db.update(announcements).set({ status: "retiree", retractedAt: new Date() }).where(eq(announcements.id, id)).returning({ title: announcements.title });
  await db.delete(notifications).where(eq(notifications.announcementId, id));
  if (a) await logAdminSafe(adminUserId, null, "annonce_retiree", a.title);
}

export async function deleteDraftAnnouncement(id: string): Promise<void> {
  const db = await getDb();
  await db.delete(announcements).where(and(eq(announcements.id, id), inArray(announcements.status, ["brouillon", "programmee"])));
}

let lastDueCheck = 0;
/** Envoie les annonces programmées arrivées à échéance (tâches planifiées et visites). */
export async function runDueAnnouncements(now = new Date(), opts: { throttle?: boolean } = {}): Promise<number> {
  if (opts.throttle) {
    if (Date.now() - lastDueCheck < 60_000) return 0;
    lastDueCheck = Date.now();
  }
  const db = await getDb();
  const due = await db
    .select({ id: announcements.id, by: announcements.createdBy })
    .from(announcements)
    .where(and(eq(announcements.status, "programmee"), lte(announcements.scheduledAt, now)));
  let n = 0;
  for (const a of due) {
    try {
      await sendAnnouncement(a.by ?? "", a.id, now);
      n++;
    } catch (e) {
      if (!(e instanceof AnnouncementError)) console.error("[annonces] envoi programmé", e);
    }
  }
  return n;
}

/** Bandeaux à afficher à cette personne maintenant. */
export async function activeBanners(userId: string, now = new Date()) {
  const db = await getDb();
  return db
    .selectDistinct({ id: announcements.id, kind: announcements.kind, title: announcements.title, body: announcements.body, url: announcements.url, linkLabel: announcements.linkLabel, bannerTo: announcements.bannerTo })
    .from(announcements)
    .innerJoin(notifications, and(eq(notifications.announcementId, announcements.id), eq(notifications.userId, userId)))
    .where(and(eq(announcements.status, "envoyee"), isNull(announcements.retractedAt), lte(announcements.bannerFrom, now), gte(announcements.bannerTo, now)))
    .limit(3);
}

// ─── Désinscription des offres partenaires (lien dans l'e-mail) ───────────

function unsubscribeKey(): Buffer {
  return createHmac("sha256", process.env.TOTP_ENCRYPTION_KEY || process.env.DATABASE_URL || "climterrain").update("desinscription-partenaires").digest();
}

export function unsubscribeToken(userId: string): string {
  const sig = createHmac("sha256", unsubscribeKey()).update(userId).digest("base64url").slice(0, 32);
  return `${userId}.${sig}`;
}

export async function unsubscribePartners(token: string): Promise<boolean> {
  const [userId, sig] = token.split(".");
  if (!userId || !sig || !/^[0-9a-f-]{36}$/i.test(userId)) return false;
  const expected = unsubscribeToken(userId).split(".")[1];
  if (expected.length !== sig.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return false;
  const db = await getDb();
  const [u] = await db.select({ p: users.notificationPrefs }).from(users).where(eq(users.id, userId));
  if (!u) return false;
  const prefs = (u.p as NotificationPrefs) ?? {};
  const types = { ...(prefs.types ?? {}), annonce_partenaire: { ...(prefs.types?.annonce_partenaire ?? {}), email: false } };
  await db.update(users).set({ notificationPrefs: { ...prefs, types } }).where(eq(users.id, userId));
  return true;
}

/** Pour l'espace Data : derniers résultats. */
export async function recentAnnouncementResults(limit = 8) {
  const db = await getDb();
  const list = await db
    .select({ id: announcements.id, title: announcements.title, kind: announcements.kind, sentAt: announcements.sentAt })
    .from(announcements)
    .where(or(eq(announcements.status, "envoyee")))
    .orderBy(desc(announcements.sentAt))
    .limit(limit);
  const stats = await announcementStats(list.map((a) => a.id));
  return list.map((a) => ({ ...a, stats: stats.get(a.id) ?? { sent: 0, read: 0, clicked: 0, pushed: 0, emailed: 0 } }));
}
