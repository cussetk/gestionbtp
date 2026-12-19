/**
 * Notifications : création (cloche), puis envoi sur le téléphone et par e-mail selon les
 * choix de chaque personne. Toujours appelé hors transaction (connexion propriétaire).
 */
import "server-only";
import { after } from "next/server";
import { and, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { adminEvents, memberships, notifications, organizations, pushSubscriptions, users } from "@/db/schema";
import { adminCan, type AdminRole } from "@/lib/admin-roles";
import { addDays, formatIsoDate, localDate } from "@/lib/dates";
import { channelEnabled, deviceLabel, inQuietHours, localHour, notificationType, type NotificationPrefs } from "@/lib/notifications";
import type { Permission } from "@/lib/permissions";
import { sendMail, simpleMail } from "./mail";
import { unsubscribeToken } from "./announcements";
import { pushToUsers } from "./push";
import { orgsHealth } from "./admin-metrics";
import { evaluateTrophies } from "./trophies";

const PLATFORM_TZ = "America/Guadeloupe";

export type NotifyInput = {
  type: string;
  orgId: string | null;
  to: string[];
  /** La personne à l'origine de l'action ne se notifie pas elle-même. */
  exclude?: string | null;
  title: string;
  body?: string | null;
  url?: string | null;
  dedupeKey?: string | null;
};

type Row = typeof notifications.$inferSelect;

/** Après la réponse quand on est dans une requête ; sinon tout de suite (tâches planifiées, tests). */
function later(fn: () => Promise<void>): Promise<void> {
  try {
    after(fn);
    return Promise.resolve();
  } catch {
    return fn().catch((e) => console.error("[notifications] envoi", e));
  }
}

function appUrl(): string {
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return (process.env.APP_URL || (prod ? `https://${prod}` : "http://localhost:3000")).replace(/\/$/, "");
}

/** Crée les notifications (une par personne, sans doublon), puis les envoie. */
export async function notify(input: NotifyInput): Promise<Row[]> {
  let to = [...new Set(input.to)].filter((u) => u && u !== input.exclude);
  if (to.length === 0) return [];
  const db = await getDb();
  if (input.orgId) {
    // Seulement les personnes qui ont accès au logiciel dans cette entreprise.
    const ok = await db
      .select({ id: memberships.userId })
      .from(memberships)
      .where(and(eq(memberships.orgId, input.orgId), inArray(memberships.userId, to), eq(memberships.active, true), eq(memberships.canLogin, true)));
    const allowed = new Set(ok.map((r) => r.id));
    to = to.filter((u) => allowed.has(u));
    if (to.length === 0) return [];
  }
  const rows = await db
    .insert(notifications)
    .values(
      to.map((userId) => ({
        userId,
        orgId: input.orgId,
        type: input.type,
        title: input.title.slice(0, 200),
        body: input.body?.slice(0, 500) ?? null,
        url: input.url ?? null,
        dedupeKey: input.dedupeKey ?? null,
      })),
    )
    .onConflictDoNothing()
    .returning();
  if (rows.length) await later(() => deliver(rows));
  return rows;
}

export type DeliverOptions = {
  /** Canaux voulus par l'expéditeur (annonces) ; absents = selon le type. */
  push?: boolean;
  email?: boolean;
  /** Message de service urgent : envoyé aussi pendant les heures calmes. */
  ignoreQuiet?: boolean;
  /** Lien de désinscription en bas de l'e-mail (offres partenaires). */
  unsubscribe?: boolean;
};

/** Téléphone et e-mail, selon les choix et les heures calmes de chacun. */
export async function deliver(rows: Row[], now = new Date(), opts: DeliverOptions = {}): Promise<void> {
  if (rows.length === 0) return;
  const db = await getDb();
  const people = await db
    .select({ id: users.id, email: users.email, prefs: users.notificationPrefs })
    .from(users)
    .where(inArray(users.id, [...new Set(rows.map((r) => r.userId))]));
  const byId = new Map(people.map((p) => [p.id, p]));
  const orgIds = [...new Set(rows.map((r) => r.orgId).filter(Boolean) as string[])];
  const tzs = new Map(
    orgIds.length ? (await db.select({ id: organizations.id, tz: organizations.timezone }).from(organizations).where(inArray(organizations.id, orgIds))).map((o) => [o.id, o.tz]) : [],
  );
  const base = appUrl();
  for (const r of rows) {
    const p = byId.get(r.userId);
    if (!p) continue;
    const prefs = p.prefs as NotificationPrefs;
    const tz = (r.orgId && tzs.get(r.orgId)) || PLATFORM_TZ;
    const link = `/n/${r.id}`;
    if (opts.push !== false && channelEnabled(prefs, r.type, "push") && (opts.ignoreQuiet || !inQuietHours(prefs, now, tz))) {
      const reached = await pushToUsers([r.userId], { id: r.id, title: r.title, body: r.body, url: link, tag: r.type });
      if (reached.size) await db.update(notifications).set({ pushedAt: new Date() }).where(eq(notifications.id, r.id));
    }
    if ((opts.email ?? true) && channelEnabled(prefs, r.type, "email")) {
      const ok = await sendMail({
        to: p.email,
        subject: r.title,
        html: simpleMail({
          title: r.title,
          intro: r.body ?? undefined,
          rows: [],
          button: { label: "Ouvrir dans ClimTerrain", href: `${base}${link}` },
          footer: opts.unsubscribe
            ? { text: "Vous recevez cette offre d'un partenaire de ClimTerrain.", link: { label: "Ne plus recevoir ces offres par e-mail", href: `${base}/desinscription?t=${unsubscribeToken(p.id)}` } }
            : { text: "Vous pouvez choisir les alertes reçues par e-mail dans ClimTerrain, menu Notifications, Réglages." },
        }),
      });
      if (ok) await db.update(notifications).set({ emailedAt: new Date() }).where(eq(notifications.id, r.id));
    }
  }
}

// ─── Destinataires ────────────────────────────────────────────────────────

/** Membres actifs (avec accès) qui ont ce droit ; le propriétaire a tous les droits. */
export async function orgAudience(orgId: string, permission: Permission): Promise<string[]> {
  const db = await getDb();
  const r = (await db.execute(sql`
    select m.user_id from memberships m
    where m.org_id = ${orgId} and m.active and m.can_login
      and (m.role = 'proprietaire' or ${permission} = any(m.permissions))`)) as unknown as { rows: { user_id: string }[] } | { user_id: string }[];
  const rows = Array.isArray(r) ? r : r.rows;
  return rows.map((x) => x.user_id);
}

/** Gestionnaires de la plateforme ayant ce droit. */
export async function adminAudience(cap: Parameters<typeof adminCan>[1]): Promise<string[]> {
  const db = await getDb();
  const emails = (process.env.PLATFORM_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const rows = await db
    .select({ id: users.id, role: users.adminRole })
    .from(users)
    .where(or(eq(users.isPlatformAdmin, true), sql`${users.adminRole} is not null`, emails.length ? inArray(users.email, emails) : sql`false`));
  return rows.filter((r) => adminCan((r.role as AdminRole | null) ?? "proprietaire", cap)).map((r) => r.id);
}

/** Envoi vers les personnes ayant le droit indiqué par le type (raccourci). */
export async function notifyOrg(orgId: string, input: Omit<NotifyInput, "orgId" | "to">): Promise<Row[]> {
  const t = notificationType(input.type);
  if (!t?.permission) throw new Error(`Type sans droit : ${input.type}`);
  return notify({ ...input, orgId, to: await orgAudience(orgId, t.permission) });
}

export async function notifyAdmins(input: Omit<NotifyInput, "orgId" | "to">): Promise<Row[]> {
  const t = notificationType(input.type);
  if (!t?.adminCap) throw new Error(`Type sans droit gestionnaire : ${input.type}`);
  return notify({ ...input, orgId: null, to: await adminAudience(t.adminCap) });
}

/** Journal du gestionnaire, sans jamais bloquer l'action. */
export async function logAdminSafe(adminUserId: string, orgId: string | null, action: string, detail: string | null): Promise<void> {
  if (!adminUserId) return;
  await safely(async () => {
    const db = await getDb();
    await db.insert(adminEvents).values({ adminUserId, action, detail, orgId });
  });
}

/** Ne jamais faire échouer l'action de l'utilisateur à cause d'une notification. */
export async function safely(fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    console.error("[notifications]", e);
  }
}

// ─── Lecture ──────────────────────────────────────────────────────────────

function visible(userId: string, orgId: string) {
  return and(eq(notifications.userId, userId), or(eq(notifications.orgId, orgId), isNull(notifications.orgId)));
}

export async function listNotifications(userId: string, orgId: string, opts: { limit?: number; unread?: boolean } = {}) {
  const db = await getDb();
  return db
    .select()
    .from(notifications)
    .where(and(visible(userId, orgId), opts.unread ? isNull(notifications.readAt) : undefined))
    .orderBy(desc(notifications.createdAt))
    .limit(opts.limit ?? 100);
}

export async function unreadCount(userId: string, orgId: string): Promise<number> {
  const db = await getDb();
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(visible(userId, orgId), isNull(notifications.readAt)));
  return r?.n ?? 0;
}

/** Marque lue et renvoie le lien à ouvrir (null si inconnue). */
export async function openNotification(userId: string, id: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = await getDb();
  const [n] = await db
    .update(notifications)
    .set({ readAt: sql`coalesce(${notifications.readAt}, now())`, clickedAt: sql`coalesce(${notifications.clickedAt}, now())` })
    .where(and(eq(notifications.id, id), eq(notifications.userId, userId)))
    .returning({ url: notifications.url });
  return n ? (n.url ?? "/notifications") : null;
}

export async function markAllRead(userId: string, orgId: string): Promise<void> {
  const db = await getDb();
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(visible(userId, orgId), isNull(notifications.readAt)));
}

/** Ménage : notifications lues de plus de 90 jours. */
export async function purgeOldNotifications(now = new Date()): Promise<void> {
  const db = await getDb();
  await db.delete(notifications).where(and(lt(notifications.createdAt, new Date(now.getTime() - 90 * 86_400_000)), sql`${notifications.readAt} is not null`));
}

// ─── Réglages et appareils ────────────────────────────────────────────────

export async function getNotificationPrefs(userId: string): Promise<NotificationPrefs> {
  const db = await getDb();
  const [u] = await db.select({ p: users.notificationPrefs }).from(users).where(eq(users.id, userId));
  return (u?.p as NotificationPrefs) ?? {};
}

export async function saveNotificationPrefs(userId: string, prefs: NotificationPrefs): Promise<void> {
  const db = await getDb();
  await db.update(users).set({ notificationPrefs: prefs }).where(eq(users.id, userId));
}

export type PushSubscriptionInput = { endpoint: string; keys: { p256dh: string; auth: string } };

export async function savePushSubscription(userId: string, sub: PushSubscriptionInput, userAgent: string | null): Promise<void> {
  if (!/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 1000 || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error("Abonnement invalide");
  const db = await getDb();
  await db
    .insert(pushSubscriptions)
    .values({ userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, device: deviceLabel(userAgent) })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, device: deviceLabel(userAgent), failures: 0 },
    });
}

export async function removePushSubscription(userId: string, endpointOrId: string): Promise<void> {
  const db = await getDb();
  await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), /^[0-9a-f-]{36}$/i.test(endpointOrId) ? eq(pushSubscriptions.id, endpointOrId) : eq(pushSubscriptions.endpoint, endpointOrId)));
}

export async function userDevices(userId: string) {
  const db = await getDb();
  return db
    .select({ id: pushSubscriptions.id, device: pushSubscriptions.device, createdAt: pushSubscriptions.createdAt, lastSuccessAt: pushSubscriptions.lastSuccessAt, endpoint: pushSubscriptions.endpoint })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId))
    .orderBy(desc(pushSubscriptions.createdAt));
}

/** Essai depuis les réglages : sur le téléphone seulement, même pendant les heures calmes. */
export async function sendTestPush(userId: string): Promise<boolean> {
  const reached = await pushToUsers([userId], { title: "ClimTerrain", body: "Les notifications fonctionnent sur cet appareil.", url: "/notifications", tag: "essai" });
  return reached.size > 0;
}

// ─── Tâche du soir ────────────────────────────────────────────────────────

type Q<T> = { rows: T[] } | T[];
const rowsOf = <T>(r: Q<T>): T[] => (Array.isArray(r) ? r : r.rows);

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

function timeIn(d: Date, tz: string): string {
  return new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: tz }).format(d);
}

/**
 * Appelée plusieurs fois par jour (planification Vercel) : chaque entreprise est traitée quand
 * il est entre 16 h et 20 h chez elle, une seule fois par jour (clés anti-doublon datées).
 */
export async function runDailyNotifications(now = new Date(), opts: { force?: boolean } = {}): Promise<{ orgs: number; created: number }> {
  const db = await getDb();
  const orgs = await db
    .select({ id: organizations.id, tz: organizations.timezone })
    .from(organizations)
    .where(and(eq(organizations.status, "active"), sql`${organizations.plan} <> 'demo'`));
  let created = 0;
  let done = 0;
  for (const o of orgs) {
    const h = localHour(now, o.tz);
    if (!opts.force && (h < 16 || h > 20)) continue;
    done++;
    created += await eveningForOrg(o.id, o.tz, localDate(o.tz, now));
    await safely(() => evaluateTrophies(o.id, o.tz, now));
  }
  const h = localHour(now, PLATFORM_TZ);
  if (opts.force || (h >= 16 && h <= 20)) created += await eveningForPlatform(localDate(PLATFORM_TZ, now));
  await purgeOldNotifications(now);
  return { orgs: done, created };
}

async function eveningForOrg(orgId: string, tz: string, today: string): Promise<number> {
  const db = await getDb();
  const tomorrow = addDays(today, 1);
  let n = 0;

  // Interventions de demain, par technicien.
  const jobs = rowsOf(
    (await db.execute(sql`
      select it.user_id, i.id, i.scheduled_start, i.title, coalesce(c.company_name, trim(concat(c.last_name, ' ', c.first_name))) as client
      from interventions i
      join intervention_technicians it on it.intervention_id = i.id
      join memberships m on m.org_id = i.org_id and m.user_id = it.user_id and m.active and m.can_login
      left join clients c on c.id = i.client_id
      where i.org_id = ${orgId} and i.deleted_at is null and i.status not in ('annulee', 'terminee')
        and (i.scheduled_start at time zone ${tz})::date = ${tomorrow}::date
      order by i.scheduled_start`)) as unknown as Q<{ user_id: string; id: string; scheduled_start: string | Date; title: string | null; client: string | null }>,
  );
  const byTech = new Map<string, typeof jobs>();
  for (const j of jobs) byTech.set(j.user_id, [...(byTech.get(j.user_id) ?? []), j]);
  for (const [userId, list] of byTech) {
    const first = list[0];
    const r = await notify({
      type: "demain",
      orgId,
      to: [userId],
      title: `Demain : ${plural(list.length, "intervention", "interventions")}`,
      body: `Première à ${timeIn(new Date(first.scheduled_start), tz)}${first.client ? `, ${first.client}` : ""}. Ouvrez l'appli en wifi ce soir pour préparer votre journée.`,
      url: list.length === 1 ? `/interventions/${first.id}` : `/planning?semaine=${tomorrow}`,
      dedupeKey: `demain:${tomorrow}`,
    });
    n += r.length;
  }

  // Factures passées en retard cette semaine (pas les anciennes : pas d'avalanche au démarrage).
  const late = rowsOf(
    (await db.execute(sql`
      select d.id, d.number, d.due_date, d.total_ttc_cents - d.paid_cents - d.credited_cents as left_cents,
        coalesce(c.company_name, trim(concat(c.last_name, ' ', c.first_name))) as client
      from documents d left join clients c on c.id = d.client_id
      where d.org_id = ${orgId} and d.type = 'facture' and d.deleted_at is null and d.status = 'finalise'
        and d.due_date < ${today}::date and d.due_date >= ${addDays(today, -7)}::date
        and d.total_ttc_cents - d.paid_cents - d.credited_cents > 0
      order by d.due_date`)) as unknown as Q<{ id: string; number: string | null; due_date: string; left_cents: number; client: string | null }>,
  );
  if (late.length) {
    const audience = await orgAudience(orgId, "factures.voir");
    if (late.length <= 3) {
      for (const f of late) {
        n += (
          await notify({
            type: "facture_retard",
            orgId,
            to: audience,
            title: `Facture ${f.number ?? ""} en retard`.replace(/\s+/g, " "),
            body: `${f.client ?? "Client"} · ${(Number(f.left_cents) / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" })} restant dû depuis le ${formatIsoDate(String(f.due_date).slice(0, 10), "medium")}.`,
            url: `/documents/${f.id}`,
            dedupeKey: `facture_retard:${f.id}`,
          })
        ).length;
      }
    } else {
      n += (
        await notify({
          type: "facture_retard",
          orgId,
          to: audience,
          title: `${late.length} factures passées en retard`,
          body: late
            .slice(0, 4)
            .map((f) => f.client ?? f.number)
            .join(", "),
          url: "/factures",
          dedupeKey: `facture_retard_lot:${today}`,
        })
      ).length;
    }
  }

  // Contrats d'entretien qui se terminent dans 30 jours (sans tacite reconduction).
  const ending = rowsOf(
    (await db.execute(sql`
      select mc.id, mc.title, mc.end_on, coalesce(c.company_name, trim(concat(c.last_name, ' ', c.first_name))) as client
      from maintenance_contracts mc left join clients c on c.id = mc.client_id
      where mc.org_id = ${orgId} and mc.deleted_at is null and mc.status = 'actif' and not mc.tacit_renewal
        and mc.end_on between ${today}::date and ${addDays(today, 30)}::date`)) as unknown as Q<{ id: string; title: string | null; end_on: string; client: string | null }>,
  );
  if (ending.length) {
    const audience = await orgAudience(orgId, "contrats.gerer");
    for (const c of ending.slice(0, 5)) {
      n += (
        await notify({
          type: "contrat_renouveler",
          orgId,
          to: audience,
          title: `Contrat à renouveler : ${c.client ?? c.title ?? "client"}`,
          body: `Fin le ${formatIsoDate(String(c.end_on).slice(0, 10), "medium")}. Proposez le renouvellement.`,
          url: `/contrats/${c.id}`,
          dedupeKey: `contrat:${c.id}:${String(c.end_on).slice(0, 10)}`,
        })
      ).length;
    }
  }

  // Pièces qui expirent (30 jours avant, puis le jour même).
  const docs = rowsOf(
    (await db.execute(sql`
      select cd.id, cd.label, cd.type, cd.expires_on, cd.user_id, cd.asset_id, u.full_name, a.name as asset
      from compliance_documents cd
      left join users u on u.id = cd.user_id
      left join assets a on a.id = cd.asset_id
      where cd.org_id = ${orgId} and cd.deleted_at is null and not cd.not_applicable and cd.expires_on is not null
        and cd.expires_on between ${addDays(today, -1)}::date and ${addDays(today, 30)}::date`)) as unknown as Q<{
      id: string;
      label: string | null;
      type: string;
      expires_on: string;
      user_id: string | null;
      asset_id: string | null;
      full_name: string | null;
      asset: string | null;
    }>,
  );
  if (docs.length) {
    const audience = await orgAudience(orgId, "rh.gerer");
    for (const d of docs.slice(0, 8)) {
      const on = String(d.expires_on).slice(0, 10);
      const now0 = on <= today;
      const who = d.full_name ?? d.asset ?? "";
      n += (
        await notify({
          type: "document_expire",
          orgId,
          to: audience,
          title: `${d.label ?? "Pièce"}${who ? ` de ${who}` : ""} ${now0 ? "expire aujourd'hui" : "expire bientôt"}`,
          body: now0 ? "Demandez la nouvelle version." : `Valable jusqu'au ${formatIsoDate(on, "medium")}.`,
          url: d.user_id ? `/equipe/${d.user_id}?onglet=documents` : d.asset_id ? `/materiel/${d.asset_id}` : "/documents",
          dedupeKey: `doc:${d.id}:${on}:${now0 ? "0" : "30"}`,
        })
      ).length;
    }
  }

  // Matériel dont la mise à disposition se termine aujourd'hui.
  const back = rowsOf(
    (await db.execute(sql`
      select b.id, b.asset_id, a.name, b.label from asset_bookings b join assets a on a.id = b.asset_id
      where b.org_id = ${orgId} and b.end_on = ${today}::date and b.returned_on is null and b.deleted_at is null`)) as unknown as Q<{
      id: string;
      asset_id: string;
      name: string;
      label: string | null;
    }>,
  );
  if (back.length) {
    const audience = await orgAudience(orgId, "materiel.gerer");
    for (const b of back.slice(0, 5)) {
      n += (
        await notify({
          type: "materiel_retour",
          orgId,
          to: audience,
          title: `À récupérer : ${b.name}`,
          body: b.label ? `Fin de la mise à disposition (${b.label}) aujourd'hui.` : "Fin de la mise à disposition aujourd'hui.",
          url: `/materiel/${b.asset_id}`,
          dedupeKey: `materiel:${b.id}`,
        })
      ).length;
    }
  }
  return n;
}

async function eveningForPlatform(today: string): Promise<number> {
  const db = await getDb();
  let n = 0;
  const ending = await db
    .select({ id: organizations.id, name: organizations.name, end: organizations.trialEndsOn })
    .from(organizations)
    .where(and(eq(organizations.status, "active"), eq(organizations.plan, "essai"), gte(organizations.trialEndsOn, today), lte(organizations.trialEndsOn, addDays(today, 3))));
  for (const o of ending) {
    n += (
      await notifyAdmins({
        type: "admin_essai_fin",
        title: `Fin d'essai le ${formatIsoDate(o.end!, "medium")} : ${o.name}`,
        body: "Appelez-le pour lui proposer l'abonnement.",
        url: `/admin/${o.id}`,
        dedupeKey: `essai_fin:${o.id}:${o.end}`,
      })
    ).length;
  }
  // Clients payants qui décrochent (une fois par semaine au plus).
  const live = rowsOf(
    (await db.execute(sql`select s.org_id, o.name from subscriptions s join organizations o on o.id = s.org_id where s.status in ('active', 'trialing', 'past_due')`)) as unknown as Q<{
      org_id: string;
      name: string;
    }>,
  );
  if (live.length) {
    const health = await orgsHealth(live.map((l) => l.org_id));
    const week = Math.floor(new Date(`${today}T12:00:00Z`).getTime() / (7 * 86_400_000));
    for (const l of live) {
      const h = health.get(l.org_id);
      if (h?.level !== "a_risque") continue;
      n += (
        await notifyAdmins({
          type: "admin_decroche",
          title: `${l.name} décroche`,
          body: h.reasons.join(" · ") || null,
          url: `/admin/${l.org_id}`,
          dedupeKey: `decroche:${l.org_id}:${week}`,
        })
      ).length;
    }
  }
  return n;
}
