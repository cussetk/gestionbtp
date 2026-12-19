/**
 * Tableau de bord du gestionnaire : revenu récurrent, essais, conversion, résiliations,
 * inscriptions, encaissé ; et santé de chaque compte client (volumes seulement).
 */
import "server-only";
import { and, gte, inArray, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { billingEvents, organizations, subscriptionHistory, subscriptions } from "@/db/schema";
import { isLive, monthEnds, mrrAt, rate, weekOf } from "@/lib/billing";
import { accountHealth, type HealthInput } from "@/lib/health";
import { addDays, localDate } from "@/lib/dates";
import { trialState } from "@/lib/trial";

const PAID_TYPES = ["invoice.paid", "paiement_manuel"];

export async function saasDashboard(today: string) {
  const db = await getDb();
  const orgs = await db
    .select({ id: organizations.id, name: organizations.name, status: organizations.status, plan: organizations.plan, createdAt: organizations.createdAt, trialEndsOn: organizations.trialEndsOn, tz: organizations.timezone, subscribeRequestedAt: organizations.subscribeRequestedAt })
    .from(organizations)
    .where(ne(organizations.plan, "demo"));
  const ids = orgs.map((o) => o.id);
  const subs = ids.length ? await db.select().from(subscriptions).where(inArray(subscriptions.orgId, ids)) : [];
  const history = ids.length ? await db.select().from(subscriptionHistory).where(inArray(subscriptionHistory.orgId, ids)) : [];
  const since = new Date(`${addDays(today, -400)}T00:00:00Z`);
  const paid = await db
    .select({ orgId: billingEvents.orgId, amount: billingEvents.amountCents, at: billingEvents.occurredAt })
    .from(billingEvents)
    .where(and(inArray(billingEvents.type, PAID_TYPES), gte(billingEvents.occurredAt, since)));

  const live = subs.filter((s) => isLive(s.status));
  const mrr = live.reduce((t, s) => t + s.mrrCents, 0);
  const subByOrg = new Map(subs.map((s) => [s.orgId, s]));

  const trials = orgs
    .filter((o) => o.status === "active")
    .map((o) => ({ o, t: trialState(o.plan, o.trialEndsOn, localDate(o.tz)) }))
    .filter((x) => x.t.kind === "running") as { o: (typeof orgs)[number]; t: { kind: "running"; endsOn: string; daysLeft: number } }[];

  // Conversion : essais terminés ces 90 derniers jours devenus payants.
  const ended = orgs.filter((o) => o.trialEndsOn && o.trialEndsOn < today && o.trialEndsOn >= addDays(today, -90));
  const converted = ended.filter((o) => subByOrg.has(o.id));
  // Résiliations sur 30 jours.
  const cut = new Date(`${addDays(today, -30)}T00:00:00Z`);
  const canceled30 = subs.filter((s) => s.status === "canceled" && s.canceledAt && s.canceledAt >= cut);

  const months = monthEnds(today, 12);
  const points = history.map((h) => ({ orgId: h.orgId, status: h.status, mrrCents: h.mrrCents, at: h.at }));
  const mrrSeries = months.map((m) => ({ month: m.month, cents: mrrAt(points, m.end) }));
  const cashSeries = months.map((m) => ({ month: m.month, cents: paid.filter((p) => p.at.toISOString().slice(0, 7) === m.month).reduce((t, p) => t + (p.amount ?? 0), 0) }));

  const weeks = Array.from({ length: 12 }, (_, i) => addDays(weekOf(today), -7 * (11 - i)));
  const signups = weeks.map((w) => ({ week: w, count: orgs.filter((o) => weekOf(o.createdAt.toISOString().slice(0, 10)) === w).length }));

  const byPlan = new Map<string, { count: number; mrr: number }>();
  for (const s of live) {
    const cur = byPlan.get(s.planKey) ?? { count: 0, mrr: 0 };
    byPlan.set(s.planKey, { count: cur.count + 1, mrr: cur.mrr + s.mrrCents });
  }

  return {
    mrr,
    arr: mrr * 12,
    paying: live.length,
    pending: orgs.filter((o) => o.status === "en_attente").length,
    trials: trials.map((x) => ({ id: x.o.id, name: x.o.name, endsOn: x.t.endsOn, daysLeft: x.t.daysLeft, wantsToSubscribe: !!x.o.subscribeRequestedAt })).sort((a, b) => a.daysLeft - b.daysLeft),
    conversion: { rate: rate(converted.length, ended.length), converted: converted.length, ended: ended.length },
    churn: { rate: rate(canceled30.length, live.length + canceled30.length), count: canceled30.length, lostMrr: canceled30.reduce((t, s) => t + s.mrrCents, 0) },
    mrrSeries,
    cashSeries,
    signups,
    byPlan: [...byPlan.entries()].map(([planKey, v]) => ({ planKey, ...v })).sort((a, b) => b.mrr - a.mrr),
    unpaid: subs
      .filter((s) => s.status === "past_due" || s.status === "unpaid")
      .map((s) => ({ orgId: s.orgId, name: orgs.find((o) => o.id === s.orgId)?.name ?? "?", since: s.pastDueSince, mrr: s.mrrCents, status: s.status })),
    cash30: paid.filter((p) => p.at >= cut).reduce((t, p) => t + (p.amount ?? 0), 0),
  };
}

export type OrgHealth = HealthInput & { orgId: string; level: ReturnType<typeof accountHealth>["level"]; reasons: string[] };

/** Santé de chaque entreprise (hors démo), en une requête. */
export async function orgsHealth(orgIds?: string[]): Promise<Map<string, OrgHealth>> {
  const db = await getDb();
  const rows = await db.execute<{
    id: string;
    created_at: string;
    plan: string;
    trial_ends_on: string | null;
    tz: string;
    last_login: string | null;
    members: number;
    active_users: number;
    docs_month: number;
    invoices_month: number;
    interventions_month: number;
    m_clients: boolean;
    m_devis: boolean;
    m_factures: boolean;
    m_interventions: boolean;
    m_contrats: boolean;
    m_achats: boolean;
    m_tresorerie: boolean;
    m_materiel: boolean;
  }>(sql`
    select o.id, o.created_at, o.plan, o.trial_ends_on, o.timezone as tz,
      (select max(u.last_login_at) from memberships m join users u on u.id = m.user_id where m.org_id = o.id) as last_login,
      (select count(*)::int from memberships m where m.org_id = o.id and m.active) as members,
      (select count(*)::int from memberships m join users u on u.id = m.user_id where m.org_id = o.id and m.active and u.last_login_at > now() - interval '30 days') as active_users,
      (select count(*)::int from documents d where d.org_id = o.id and d.deleted_at is null and d.created_at > now() - interval '30 days') as docs_month,
      (select count(*)::int from documents d where d.org_id = o.id and d.deleted_at is null and d.type = 'facture' and d.status <> 'brouillon' and d.created_at > now() - interval '30 days') as invoices_month,
      (select count(*)::int from interventions i where i.org_id = o.id and i.deleted_at is null and i.status = 'terminee' and i.finished_at > now() - interval '30 days') as interventions_month,
      exists(select 1 from clients c where c.org_id = o.id and c.deleted_at is null) as m_clients,
      exists(select 1 from documents d where d.org_id = o.id and d.type = 'devis' and d.deleted_at is null) as m_devis,
      exists(select 1 from documents d where d.org_id = o.id and d.type = 'facture' and d.status <> 'brouillon') as m_factures,
      exists(select 1 from interventions i where i.org_id = o.id and i.deleted_at is null) as m_interventions,
      exists(select 1 from maintenance_contracts mc where mc.org_id = o.id and mc.deleted_at is null) as m_contrats,
      exists(select 1 from purchase_invoices p where p.org_id = o.id and p.deleted_at is null) as m_achats,
      exists(select 1 from cash_entries ce where ce.org_id = o.id) as m_tresorerie,
      exists(select 1 from assets a where a.org_id = o.id and a.deleted_at is null) as m_materiel
    from organizations o
    where o.plan <> 'demo' and o.status = 'active' ${orgIds?.length ? sql`and o.id in (${sql.join(orgIds.map((x) => sql`${x}`), sql`, `)})` : sql``}
  `);
  const out = new Map<string, OrgHealth>();
  const list = Array.isArray(rows) ? rows : (rows as { rows: typeof rows }).rows;
  for (const r of list as unknown as Array<Record<string, unknown>>) {
    const modules = ["clients", "devis", "factures", "interventions", "contrats", "achats", "tresorerie", "materiel"].filter((m) => r[`m_${m}`]);
    if (Number(r.members) > 1) modules.push("equipe");
    const t = trialState(String(r.plan), (r.trial_ends_on as string | null) ?? null, localDate(String(r.tz)));
    const input: HealthInput = {
      lastLoginAt: r.last_login ? new Date(r.last_login as string) : null,
      activeUsers30: Number(r.active_users),
      members: Number(r.members),
      docsMonth: Number(r.docs_month),
      invoicesMonth: Number(r.invoices_month),
      interventionsMonth: Number(r.interventions_month),
      modules,
      createdAt: new Date(r.created_at as string),
      trialDaysLeft: t.kind === "running" ? t.daysLeft : null,
    };
    const h = accountHealth(input);
    out.set(String(r.id), { ...input, orgId: String(r.id), level: h.level, reasons: h.reasons });
  }
  return out;
}
