/**
 * Prospection de ClimTerrain (espace gestionnaire) : prospects, étapes, relances, fil d'activité,
 * import, objectif de clients signés, rapprochement avec les espaces ouverts.
 */
import "server-only";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { memberships, organizations, prospectActivities, prospects, subscriptions, users } from "@/db/schema";
import { addDays } from "@/lib/dates";
import { ACTIVE_STAGES, DEFAULT_TEMPLATES, PROSPECT_STAGES, dueOf, stageLabel, type ProspectStage, type Template } from "@/lib/prospects";
import { escapeLike } from "@/lib/text";
import { getPlatformSetting, logAdmin, setPlatformSetting } from "./admin-security";

export class ProspectError extends Error {
  constructor(
    message: string,
    public field?: string,
  ) {
    super(message);
  }
}

export type ProspectRow = typeof prospects.$inferSelect;

export type ProspectInput = {
  company: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  trade: string | null;
  size: string | null;
  website: string | null;
  siren: string | null;
  source: string | null;
  stage: ProspectStage;
  priority: string | null;
  planKey: string | null;
  usersEstimate: number | null;
  nextAction: string | null;
  nextActionOn: string | null;
  notes: string | null;
};

export async function listProspects(opts: { q?: string; stage?: string; city?: string; priority?: string; due?: string; today: string; includeClosed?: boolean }) {
  const db = await getDb();
  const where: SQL[] = [isNull(prospects.deletedAt)];
  if (opts.stage) where.push(eq(prospects.stage, opts.stage));
  else if (!opts.includeClosed) where.push(inArray(prospects.stage, ACTIVE_STAGES));
  if (opts.city) where.push(eq(prospects.city, opts.city));
  if (opts.priority) where.push(eq(prospects.priority, opts.priority));
  if (opts.q) {
    const like = `%${escapeLike(opts.q)}%`;
    where.push(or(ilike(prospects.company, like), ilike(prospects.contactName, like), ilike(prospects.phone, like), ilike(prospects.city, like), ilike(prospects.trade, like))!);
  }
  if (opts.due === "retard") where.push(sql`${prospects.nextActionOn} < ${opts.today}`);
  if (opts.due === "aujourdhui") where.push(eq(prospects.nextActionOn, opts.today));
  if (opts.due === "semaine") where.push(sql`${prospects.nextActionOn} <= ${addDays(opts.today, 7)}`);
  return db
    .select()
    .from(prospects)
    .where(and(...where))
    .orderBy(sql`${prospects.nextActionOn} asc nulls last`, desc(prospects.updatedAt))
    .limit(500);
}

/** Communes et effectifs par étape (filtres). */
export async function prospectFacets() {
  const db = await getDb();
  const cities = await db
    .select({ city: prospects.city, n: sql<number>`count(*)::int` })
    .from(prospects)
    .where(and(isNull(prospects.deletedAt), sql`${prospects.city} is not null`))
    .groupBy(prospects.city)
    .orderBy(desc(sql`count(*)`));
  const stages = await db
    .select({ stage: prospects.stage, n: sql<number>`count(*)::int` })
    .from(prospects)
    .where(isNull(prospects.deletedAt))
    .groupBy(prospects.stage);
  return { cities: cities.map((c) => ({ city: c.city!, n: Number(c.n) })), stages: Object.fromEntries(stages.map((s) => [s.stage, Number(s.n)])) as Record<string, number> };
}

export async function getProspect(id: string) {
  const db = await getDb();
  const [p] = await db.select().from(prospects).where(and(eq(prospects.id, id), isNull(prospects.deletedAt)));
  if (!p) return null;
  const activities = await db
    .select({ id: prospectActivities.id, kind: prospectActivities.kind, text: prospectActivities.text, at: prospectActivities.at, adminName: users.fullName })
    .from(prospectActivities)
    .leftJoin(users, eq(users.id, prospectActivities.adminUserId))
    .where(eq(prospectActivities.prospectId, id))
    .orderBy(desc(prospectActivities.at));
  const org = p.orgId
    ? (
        await db
          .select({ id: organizations.id, name: organizations.name, status: organizations.status, plan: organizations.plan, trialEndsOn: organizations.trialEndsOn, subStatus: subscriptions.status, mrr: subscriptions.mrrCents })
          .from(organizations)
          .leftJoin(subscriptions, eq(subscriptions.orgId, organizations.id))
          .where(eq(organizations.id, p.orgId))
      )[0]
    : null;
  return { prospect: p, activities, org: org ?? null };
}

async function addActivity(prospectId: string, adminUserId: string, kind: string, text: string) {
  const db = await getDb();
  await db.insert(prospectActivities).values({ prospectId, adminUserId, kind, text });
}

export async function saveProspect(adminUserId: string, input: ProspectInput, id?: string): Promise<{ id: string }> {
  const db = await getDb();
  if (id) {
    const [cur] = await db.select({ stage: prospects.stage }).from(prospects).where(and(eq(prospects.id, id), isNull(prospects.deletedAt)));
    if (!cur) throw new ProspectError("Prospect introuvable.");
    await db
      .update(prospects)
      .set({ ...input, ...(cur.stage !== input.stage ? { stageChangedAt: new Date() } : {}) })
      .where(eq(prospects.id, id));
    if (cur.stage !== input.stage) await addActivity(id, adminUserId, "etape", `${stageLabel(cur.stage)} → ${stageLabel(input.stage)}`);
    return { id };
  }
  const dup = input.phone || input.email
    ? await db
        .select({ id: prospects.id, company: prospects.company })
        .from(prospects)
        .where(and(isNull(prospects.deletedAt), or(input.phone ? eq(prospects.phone, input.phone) : undefined, input.email ? eq(prospects.email, input.email) : undefined)))
        .limit(1)
    : [];
  if (dup[0]) throw new ProspectError(`Ce contact existe déjà : ${dup[0].company}.`, input.phone ? "phone" : "email");
  const [row] = await db
    .insert(prospects)
    .values({ ...input, ownerId: adminUserId })
    .returning({ id: prospects.id });
  await addActivity(row.id, adminUserId, "etape", `Ajouté (${stageLabel(input.stage)})`);
  return row;
}

export async function deleteProspect(id: string): Promise<void> {
  const db = await getDb();
  await db.update(prospects).set({ deletedAt: new Date() }).where(eq(prospects.id, id));
}

export async function moveProspect(adminUserId: string, id: string, stage: ProspectStage, reason?: string | null): Promise<void> {
  if (!PROSPECT_STAGES.some((s) => s.key === stage)) throw new ProspectError("Étape inconnue.");
  const db = await getDb();
  const [cur] = await db.select({ stage: prospects.stage }).from(prospects).where(and(eq(prospects.id, id), isNull(prospects.deletedAt)));
  if (!cur) throw new ProspectError("Prospect introuvable.");
  if (cur.stage === stage) return;
  await db
    .update(prospects)
    .set({ stage, stageChangedAt: new Date(), ...(stage === "perdu" ? { lostReason: reason ?? null, nextActionOn: null } : {}), ...(stage === "signe" ? { nextActionOn: null } : {}) })
    .where(eq(prospects.id, id));
  await addActivity(id, adminUserId, "etape", `${stageLabel(cur.stage)} → ${stageLabel(stage)}${reason ? ` (${reason})` : ""}`);
}

/** Note, appel, message… et, en option, la prochaine action. */
export async function logProspectActivity(adminUserId: string, id: string, kind: string, text: string, next?: { action: string | null; on: string | null }): Promise<void> {
  const db = await getDb();
  const [cur] = await db.select({ stage: prospects.stage }).from(prospects).where(and(eq(prospects.id, id), isNull(prospects.deletedAt)));
  if (!cur) throw new ProspectError("Prospect introuvable.");
  if (text.trim()) await addActivity(id, adminUserId, kind, text.trim().slice(0, 2000));
  const patch: Partial<ProspectRow> = { updatedAt: new Date() };
  if (next) {
    patch.nextAction = next.action;
    patch.nextActionOn = next.on;
  }
  // Un premier échange fait passer « À contacter » à « Premier contact ».
  if (cur.stage === "nouveau" && ["appel", "whatsapp", "email", "rdv"].includes(kind)) {
    patch.stage = "contacte";
    patch.stageChangedAt = new Date();
    await addActivity(id, adminUserId, "etape", `${stageLabel("nouveau")} → ${stageLabel("contacte")}`);
  }
  if (kind === "demo" && ["nouveau", "contacte"].includes(cur.stage)) {
    patch.stage = "demo";
    patch.stageChangedAt = new Date();
    await addActivity(id, adminUserId, "etape", `${stageLabel(cur.stage)} → ${stageLabel("demo")}`);
  }
  await db.update(prospects).set(patch).where(eq(prospects.id, id));
}

export async function snoozeProspect(id: string, on: string): Promise<void> {
  const db = await getDb();
  await db.update(prospects).set({ nextActionOn: on }).where(eq(prospects.id, id));
}

/** Relie le prospect à l'espace ClimTerrain qu'il a ouvert (essai, puis client). */
export async function linkProspectOrg(adminUserId: string, id: string, orgId: string | null): Promise<void> {
  const db = await getDb();
  const [p] = await db.select({ stage: prospects.stage, company: prospects.company }).from(prospects).where(eq(prospects.id, id));
  if (!p) throw new ProspectError("Prospect introuvable.");
  if (!orgId) {
    await db.update(prospects).set({ orgId: null }).where(eq(prospects.id, id));
    return;
  }
  const [o] = await db.select({ name: organizations.name, plan: organizations.plan }).from(organizations).where(eq(organizations.id, orgId));
  if (!o) throw new ProspectError("Espace introuvable.");
  const [sub] = await db.select({ status: subscriptions.status }).from(subscriptions).where(eq(subscriptions.orgId, orgId));
  const stage: ProspectStage = sub && ["active", "trialing", "past_due"].includes(sub.status) ? "signe" : o.plan === "essai" ? "essai" : (p.stage as ProspectStage);
  await db.update(prospects).set({ orgId, stage, stageChangedAt: stage !== p.stage ? new Date() : undefined }).where(eq(prospects.id, id));
  await addActivity(id, adminUserId, "etape", `Relié à l'espace « ${o.name} »${stage !== p.stage ? ` : ${stageLabel(stage)}` : ""}`);
  await logAdmin(adminUserId, "prospect_converti", p.company, orgId);
}

/** Espaces dont le propriétaire a le même e-mail ou téléphone que le prospect (rapprochement proposé). */
export async function matchingOrgs(p: Pick<ProspectRow, "email" | "phone" | "company">) {
  const db = await getDb();
  const conds: SQL[] = [ilike(organizations.name, `%${escapeLike(p.company.slice(0, 30))}%`)];
  if (p.email) conds.push(eq(users.email, p.email.toLowerCase()));
  if (p.phone) conds.push(eq(users.phone, p.phone));
  return db
    .selectDistinct({ id: organizations.id, name: organizations.name, plan: organizations.plan, status: organizations.status })
    .from(organizations)
    .innerJoin(memberships, and(eq(memberships.orgId, organizations.id), eq(memberships.role, "proprietaire")))
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(sql`${organizations.plan} <> 'demo'`, or(...conds)))
    .limit(5);
}

export async function orgOptions() {
  const db = await getDb();
  return db.select({ id: organizations.id, name: organizations.name }).from(organizations).where(sql`${organizations.plan} <> 'demo'`).orderBy(asc(organizations.name));
}

/** Import d'une liste : ignore les doublons (même téléphone ou e-mail, ou même nom et commune). */
export async function importProspects(adminUserId: string, rows: Record<string, string>[], source: string | null, today?: string): Promise<{ created: number; skipped: number }> {
  const db = await getDb();
  const existing = await db.select({ phone: prospects.phone, email: prospects.email, company: prospects.company, city: prospects.city }).from(prospects).where(isNull(prospects.deletedAt));
  const seen = new Set(existing.flatMap((e) => [e.phone, e.email, `${e.company.toLowerCase()}|${(e.city ?? "").toLowerCase()}`].filter(Boolean) as string[]));
  let created = 0;
  let skipped = 0;
  for (const r of rows.slice(0, 2000)) {
    const phone = r.phone?.replace(/\s+/g, " ").trim() || null;
    const email = r.email?.toLowerCase().trim() || null;
    const key = `${r.company.toLowerCase()}|${(r.city ?? "").toLowerCase()}`;
    if ((phone && seen.has(phone)) || (email && seen.has(email)) || seen.has(key)) {
      skipped++;
      continue;
    }
    const [row] = await db
      .insert(prospects)
      .values({
        company: r.company.slice(0, 150),
        contactName: r.contactName || null,
        phone,
        email,
        city: r.city || null,
        trade: r.trade || null,
        size: r.size || null,
        website: r.website || null,
        siren: r.siren?.replace(/\s/g, "") || null,
        notes: r.notes || null,
        source,
        stage: "nouveau",
        nextAction: today ? "Premier appel" : null,
        nextActionOn: today ?? null,
        ownerId: adminUserId,
      })
      .returning({ id: prospects.id });
    await addActivity(row.id, adminUserId, "etape", `Importé${source ? ` (${source})` : ""}`);
    for (const k of [phone, email, key]) if (k) seen.add(k);
    created++;
  }
  return { created, skipped };
}

// ─── Tableau de bord de la prospection ────────────────────────────────────

export async function prospectionDashboard(today: string) {
  const db = await getDb();
  const all = await db.select().from(prospects).where(isNull(prospects.deletedAt));
  const active = all.filter((p) => (ACTIVE_STAGES as string[]).includes(p.stage));
  const monthStart = `${today.slice(0, 7)}-01`;
  const signedMonth = all.filter((p) => p.stage === "signe" && p.stageChangedAt.toISOString().slice(0, 10) >= monthStart).length;
  const funnel = PROSPECT_STAGES.map((s) => ({ key: s.key, label: s.label, count: all.filter((p) => p.stage === s.key).length }));
  const dueList = active
    .filter((p) => p.nextActionOn && p.nextActionOn <= addDays(today, 7))
    .sort((a, b) => (a.nextActionOn ?? "").localeCompare(b.nextActionOn ?? ""))
    .slice(0, 12);
  const late = active.filter((p) => dueOf(p.nextActionOn, today) === "retard").length;
  const todayCount = active.filter((p) => dueOf(p.nextActionOn, today) === "aujourdhui").length;
  const noNext = active.filter((p) => !p.nextActionOn).length;
  // Prochain appel : en retard ou du jour, priorité haute d'abord.
  const rank = (p: ProspectRow) => (p.priority === "haute" ? 0 : p.priority === "moyenne" ? 1 : 2);
  const next =
    active
      .filter((p) => p.phone && p.nextActionOn && p.nextActionOn <= today)
      .sort((a, b) => (a.nextActionOn ?? "").localeCompare(b.nextActionOn ?? "") || rank(a) - rank(b))[0] ??
    active.filter((p) => p.phone && p.stage === "nouveau").sort((a, b) => rank(a) - rank(b))[0] ??
    null;
  const goal = await getPlatformSetting<number>("prospection_objectif", 15);
  const signedTotal = all.filter((p) => p.stage === "signe").length;
  const potentialMrr = active.reduce((t, p) => t + (p.planKey === "expert" ? 7990 : p.planKey === "essentiel" ? 1990 : p.planKey === "pro" ? 3990 : 0), 0);
  return { total: all.length, active: active.length, late, today: todayCount, noNext, signedMonth, signedTotal, goal, funnel, dueList, next, potentialMrr };
}

export async function setProspectionGoal(n: number) {
  await setPlatformSetting("prospection_objectif", Math.max(1, Math.min(1000, Math.round(n))));
}

export async function getTemplates(): Promise<Template[]> {
  return getPlatformSetting<Template[]>("prospection_modeles", DEFAULT_TEMPLATES);
}

export async function saveTemplate(t: Template): Promise<void> {
  const list = await getTemplates();
  const next = list.some((x) => x.key === t.key) ? list.map((x) => (x.key === t.key ? t : x)) : [...list, t];
  await setPlatformSetting("prospection_modeles", next);
}
