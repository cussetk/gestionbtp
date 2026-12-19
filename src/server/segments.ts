/**
 * Moteur de ciblage : faits par entreprise et par personne (une requête chacun), puis
 * application des critères. Les volumes restent modestes (quelques centaines d'espaces).
 */
import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { segments } from "@/db/schema";
import { addDays, localDate } from "@/lib/dates";
import type { HealthLevel } from "@/lib/health";
import { MODULES, REVENUE_BUCKETS, SIZE_BUCKETS, cleanCriteria, normKey, territoryOf, type CommercialStatus, type ModuleKey, type PersonRole, type SegmentCriteria, type Territory } from "@/lib/segments";
import { orgsHealth } from "./admin-metrics";

const LIVE = ["active", "trialing", "past_due"];

export type OrgFacts = {
  id: string;
  name: string;
  status: string;
  plan: string;
  createdAt: Date;
  trialEndsOn: string | null;
  tz: string;
  postalCode: string | null;
  city: string | null;
  territory: Territory | "autre";
  statuses: Set<CommercialStatus>;
  sub: { status: string; planKey: string; cycle: string; provider: string; startedAt: Date; mrrCents: number } | null;
  members: number;
  lastLoginAt: Date | null;
  docs30: number;
  interventions30: number;
  revenueLastMonthCents: number;
  revenueYearCents: number;
  modules: Set<ModuleKey>;
  brands: string[];
  refrigerants: string[];
  suppliers: string[];
  fluidCertificate: boolean;
  activeContracts: number;
  trophies: string[];
  health: HealthLevel | null;
};

type Q<T> = { rows: T[] } | T[];
const rowsOf = <T>(r: Q<T>): T[] => (Array.isArray(r) ? r : r.rows);
const arr = (v: unknown): string[] => (Array.isArray(v) ? (v as unknown[]).filter(Boolean).map(String) : typeof v === "string" && v.startsWith("{") ? v.slice(1, -1).split(",").filter(Boolean).map((x) => x.replace(/^"|"$/g, "")) : []);

/** Tout ce qu'il faut savoir de chaque entreprise (hors démo) pour cibler et observer. */
export async function orgFacts(): Promise<OrgFacts[]> {
  const db = await getDb();
  const rows = rowsOf(
    (await db.execute(sql`
      select o.id, o.name, o.status, o.plan, o.created_at, o.trial_ends_on, o.timezone as tz, o.postal_code, o.city,
        o.subscribe_requested_at is not null as asked, coalesce(o.fluid_capacity_certificate, '') <> '' as fluid_cert,
        s.status as sub_status, s.plan_key, s.cycle, s.provider, s.started_at, s.mrr_cents, s.cancel_at_period_end,
        (select count(*)::int from memberships m where m.org_id = o.id and m.active) as members,
        (select max(u.last_login_at) from memberships m join users u on u.id = m.user_id where m.org_id = o.id) as last_login,
        (select count(*)::int from documents d where d.org_id = o.id and d.deleted_at is null and d.created_at > now() - interval '30 days') as docs30,
        (select count(*)::int from interventions i where i.org_id = o.id and i.deleted_at is null and i.status = 'terminee' and i.finished_at > now() - interval '30 days') as int30,
        (select coalesce(sum(case when d.type = 'avoir' then -d.total_ht_cents else d.total_ht_cents end), 0)::bigint from documents d
          where d.org_id = o.id and d.deleted_at is null and d.type in ('facture', 'acompte', 'avoir') and d.status <> 'brouillon'
            and d.issue_date >= date_trunc('month', (now() at time zone o.timezone) - interval '1 month')::date
            and d.issue_date < date_trunc('month', now() at time zone o.timezone)::date) as rev_last_month,
        (select coalesce(sum(case when d.type = 'avoir' then -d.total_ht_cents else d.total_ht_cents end), 0)::bigint from documents d
          where d.org_id = o.id and d.deleted_at is null and d.type in ('facture', 'acompte', 'avoir') and d.status <> 'brouillon'
            and d.issue_date >= date_trunc('year', now() at time zone o.timezone)::date) as rev_year,
        exists(select 1 from documents d where d.org_id = o.id and d.type = 'devis' and d.deleted_at is null) as m_devis,
        exists(select 1 from documents d where d.org_id = o.id and d.type = 'facture' and d.status <> 'brouillon') as m_factures,
        exists(select 1 from interventions i where i.org_id = o.id and i.deleted_at is null) as m_planning,
        exists(select 1 from maintenance_contracts mc where mc.org_id = o.id and mc.deleted_at is null) as m_contrats,
        exists(select 1 from equipments e where e.org_id = o.id and e.deleted_at is null) as m_parc,
        exists(select 1 from fluid_records f where f.org_id = o.id) as m_fluides,
        exists(select 1 from purchase_invoices p where p.org_id = o.id and p.deleted_at is null) as m_achats,
        exists(select 1 from cash_entries ce where ce.org_id = o.id) as m_tresorerie,
        (exists(select 1 from compliance_documents cd where cd.org_id = o.id and cd.deleted_at is null)
          or exists(select 1 from leave_requests l where l.org_id = o.id)) as m_rh,
        exists(select 1 from assets a where a.org_id = o.id and a.deleted_at is null) as m_materiel,
        exists(select 1 from memberships m where m.org_id = o.id and m.kind = 'sous_traitant') as m_sous_traitance,
        (select array_agg(distinct upper(trim(e.brand))) from equipments e where e.org_id = o.id and e.deleted_at is null and coalesce(trim(e.brand), '') <> '') as brands,
        (select array_agg(distinct upper(trim(e.refrigerant))) from equipments e where e.org_id = o.id and e.deleted_at is null and coalesce(trim(e.refrigerant), '') <> '') as refrigerants,
        (select array_agg(distinct upper(trim(su.name))) from purchase_invoices p join suppliers su on su.id = p.supplier_id where p.org_id = o.id and p.deleted_at is null) as suppliers,
        (select count(*)::int from maintenance_contracts mc where mc.org_id = o.id and mc.deleted_at is null and mc.status = 'actif') as contracts,
        (select array_agg(t.key) from trophies t where t.org_id = o.id and (t.year = 0 or t.year = extract(year from now() at time zone o.timezone)::int)) as trophies
      from organizations o
      left join subscriptions s on s.org_id = o.id
      where o.plan <> 'demo'`)) as unknown as Q<Record<string, unknown>>,
  );
  const health = await orgsHealth();
  return rows.map((r) => {
    const id = String(r.id);
    const sub = r.sub_status
      ? { status: String(r.sub_status), planKey: String(r.plan_key), cycle: String(r.cycle), provider: String(r.provider), startedAt: new Date(r.started_at as string), mrrCents: Number(r.mrr_cents) }
      : null;
    const statuses = new Set<CommercialStatus>();
    const st = String(r.status);
    const plan = String(r.plan);
    if (st === "en_attente") statuses.add("en_attente");
    if (st === "suspendue") statuses.add("suspendu");
    if (st === "active") {
      if (sub && LIVE.includes(sub.status)) statuses.add("payant");
      else if (plan === "essai") statuses.add("essai");
      else if (plan === "payant") statuses.add("payant");
      else statuses.add("pilote");
    }
    if (r.asked && !(sub && LIVE.includes(sub.status))) statuses.add("demande_abonnement");
    if (sub?.status === "past_due" || sub?.status === "unpaid") statuses.add("impaye");
    if (r.cancel_at_period_end) statuses.add("resiliation");
    if (sub && !LIVE.includes(sub.status)) statuses.add("ancien_client");
    const modules = new Set<ModuleKey>((Object.keys(MODULES) as ModuleKey[]).filter((m) => r[`m_${m}`]));
    return {
      id,
      name: String(r.name),
      status: st,
      plan,
      createdAt: new Date(r.created_at as string),
      trialEndsOn: r.trial_ends_on ? String(r.trial_ends_on).slice(0, 10) : null,
      tz: String(r.tz),
      postalCode: (r.postal_code as string | null) ?? null,
      city: (r.city as string | null) ?? null,
      territory: territoryOf(String(r.tz), (r.postal_code as string | null) ?? null),
      statuses,
      sub,
      members: Number(r.members),
      lastLoginAt: r.last_login ? new Date(r.last_login as string) : null,
      docs30: Number(r.docs30),
      interventions30: Number(r.int30),
      revenueLastMonthCents: Number(r.rev_last_month),
      revenueYearCents: Number(r.rev_year),
      modules,
      brands: arr(r.brands).sort(),
      refrigerants: arr(r.refrigerants).sort(),
      suppliers: arr(r.suppliers).sort(),
      fluidCertificate: !!r.fluid_cert,
      activeContracts: Number(r.contracts),
      trophies: arr(r.trophies),
      health: health.get(id)?.level ?? null,
    } satisfies OrgFacts;
  });
}

export type PersonFacts = { userId: string; orgId: string; fullName: string; role: PersonRole; push: boolean; devices: string[]; prefs: unknown };

/** Personnes ayant accès au logiciel, avec leur rôle et leurs appareils. */
export async function peopleFacts(orgIds?: string[]): Promise<PersonFacts[]> {
  const db = await getDb();
  const rows = rowsOf(
    (await db.execute(sql`
      select m.user_id, m.org_id, u.full_name, m.role, m.kind, m.permissions, u.notification_prefs,
        (select array_agg(ps.device) from push_subscriptions ps where ps.user_id = m.user_id) as devices
      from memberships m join users u on u.id = m.user_id
      where m.active and m.can_login ${orgIds?.length ? sql`and m.org_id in (${sql.join(orgIds.map((x) => sql`${x}`), sql`, `)})` : sql``}`)) as unknown as Q<Record<string, unknown>>,
  );
  return rows.map((r) => {
    const perms = arr(r.permissions);
    const role: PersonRole =
      r.role === "proprietaire" ? "proprietaire" : r.kind === "sous_traitant" ? "sous_traitant" : perms.includes("factures.voir") || perms.includes("devis.voir") ? "bureau" : "technicien";
    const devices = arr(r.devices);
    return { userId: String(r.user_id), orgId: String(r.org_id), fullName: String(r.full_name), role, push: devices.length > 0, devices, prefs: r.notification_prefs };
  });
}

const any = (a: readonly string[] | undefined) => !!a && a.length > 0;
const startsWithAny = (s: string | null, prefixes: string[]) => !!s && prefixes.some((p) => s.replace(/\s/g, "").startsWith(p));

/** L'entreprise répond-elle aux critères (hors critères sur les personnes) ? */
export function orgMatches(o: OrgFacts, c: SegmentCriteria, now = new Date()): boolean {
  if (any(c.onlyOrgs) && !c.onlyOrgs!.includes(o.id)) return false;
  if (any(c.statuses) && !c.statuses!.some((s) => o.statuses.has(s))) return false;
  if (c.trialEndsWithinDays != null) {
    const today = localDate(o.tz, now);
    if (!o.statuses.has("essai") || !o.trialEndsOn || o.trialEndsOn < today || o.trialEndsOn > addDays(today, c.trialEndsWithinDays)) return false;
  }
  if (any(c.plans) && !(o.sub && LIVE.includes(o.sub.status) && c.plans!.includes(o.sub.planKey as "pro"))) return false;
  if (c.cycle && o.sub?.cycle !== c.cycle) return false;
  if (c.payment && o.sub?.provider !== c.payment) return false;
  if (c.signedUpWithinDays && now.getTime() - o.createdAt.getTime() > c.signedUpWithinDays * 86_400_000) return false;
  if (c.clientForMonthsMin && !(o.sub && LIVE.includes(o.sub.status) && now.getTime() - o.sub.startedAt.getTime() >= c.clientForMonthsMin * 30.44 * 86_400_000)) return false;
  if (any(c.territories) && !c.territories!.includes(o.territory as Territory)) return false;
  if (any(c.postalCodes) && !startsWithAny(o.postalCode, c.postalCodes!)) return false;
  if (any(c.cities) && !c.cities!.some((x) => normKey(x) === normKey(o.city ?? ""))) return false;
  if (any(c.sizes) && !c.sizes!.some((k) => {
    const b = SIZE_BUCKETS.find((x) => x.key === k)!;
    return o.members >= b.min && o.members <= b.max;
  }))
    return false;
  if (any(c.health) && !(o.health && c.health!.includes(o.health))) return false;
  if (c.inactiveDaysMin && o.lastLoginAt && now.getTime() - o.lastLoginAt.getTime() < c.inactiveDaysMin * 86_400_000) return false;
  if (c.docs30Min && o.docs30 < c.docs30Min) return false;
  if (c.interventions30Min && o.interventions30 < c.interventions30Min) return false;
  if (any(c.revenue) && !c.revenue!.some((k) => {
    const b = REVENUE_BUCKETS.find((x) => x.key === k)!;
    return o.revenueLastMonthCents >= b.min && o.revenueLastMonthCents <= b.max;
  }))
    return false;
  if (any(c.modulesUsed) && !c.modulesUsed!.every((m) => o.modules.has(m))) return false;
  if (any(c.modulesNotUsed) && c.modulesNotUsed!.some((m) => o.modules.has(m))) return false;
  if (any(c.brands) && !c.brands!.some((b) => o.brands.includes(normKey(b)))) return false;
  if (any(c.refrigerants) && !c.refrigerants!.some((b) => o.refrigerants.includes(normKey(b)))) return false;
  if (any(c.suppliers) && !c.suppliers!.some((b) => o.suppliers.includes(normKey(b)))) return false;
  if (any(c.suppliersNot) && c.suppliersNot!.some((b) => o.suppliers.includes(normKey(b)))) return false;
  if (c.fluidCertificate && o.fluidCertificate !== (c.fluidCertificate === "renseignee")) return false;
  if (c.contracts && (o.activeContracts > 0) !== (c.contracts === "avec")) return false;
  if (any(c.trophies) && !c.trophies!.some((t) => o.trophies.includes(t))) return false;
  return true;
}

export function personMatches(p: PersonFacts, c: SegmentCriteria): boolean {
  if (any(c.roles) && !c.roles!.includes(p.role)) return false;
  if (c.push && p.push !== (c.push === "active")) return false;
  if (any(c.devices) && !c.devices!.some((d) => p.devices.includes(d))) return false;
  return true;
}

export type SegmentResult = {
  orgs: OrgFacts[];
  people: PersonFacts[];
};

/** Entreprises et personnes visées par des critères. */
export async function resolveSegment(raw: SegmentCriteria, now = new Date()): Promise<SegmentResult> {
  const c = cleanCriteria(raw);
  const facts = await orgFacts();
  const include = new Set(c.includeOrgs ?? []);
  const exclude = new Set(c.excludeOrgs ?? []);
  // Par défaut : comptes en service (actifs). Les autres statuts se choisissent explicitement.
  const defaultActive = !any(c.statuses) && !any(c.onlyOrgs);
  const orgs = facts.filter((o) => !exclude.has(o.id) && (include.has(o.id) || ((!defaultActive || o.status === "active") && orgMatches(o, c, now))));
  const people = orgs.length ? (await peopleFacts(orgs.map((o) => o.id))).filter((p) => personMatches(p, c)) : [];
  return { orgs, people };
}

/** Aperçu chiffré (constructeur de segment, page d'annonce). */
export async function previewSegment(raw: SegmentCriteria) {
  const r = await resolveSegment(raw);
  const peopleOrgs = new Set(r.people.map((p) => p.orgId));
  return {
    orgs: peopleOrgs.size,
    people: r.people.length,
    pushPeople: r.people.filter((p) => p.push).length,
    sample: r.orgs
      .filter((o) => peopleOrgs.has(o.id))
      .slice(0, 12)
      .map((o) => ({ id: o.id, name: o.name })),
    orgsWithoutPeople: r.orgs.length - peopleOrgs.size,
  };
}

// ─── Segments enregistrés ─────────────────────────────────────────────────

export async function listSegments() {
  const db = await getDb();
  return db.select().from(segments).orderBy(desc(segments.updatedAt));
}

export async function getSegment(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = await getDb();
  const [s] = await db.select().from(segments).where(eq(segments.id, id));
  return s ?? null;
}

export async function saveSegment(adminUserId: string, input: { id?: string; name: string; criteria: SegmentCriteria }): Promise<{ id: string }> {
  const name = input.name.trim().slice(0, 120);
  if (!name) throw new Error("Donnez un nom au segment.");
  const criteria = cleanCriteria(input.criteria);
  const db = await getDb();
  if (input.id) {
    await db.update(segments).set({ name, criteria, updatedAt: new Date() }).where(eq(segments.id, input.id));
    return { id: input.id };
  }
  const [s] = await db.insert(segments).values({ name, criteria, createdBy: adminUserId }).returning({ id: segments.id });
  return s;
}

export async function deleteSegment(id: string): Promise<void> {
  const db = await getDb();
  await db.delete(segments).where(eq(segments.id, id));
}

/** Valeurs proposées dans le constructeur (marques, fluides, fournisseurs, communes). */
export async function segmentOptions() {
  const facts = await orgFacts();
  const count = (pick: (o: OrgFacts) => string[]) => {
    const m = new Map<string, number>();
    for (const o of facts) for (const v of new Set(pick(o))) m.set(v, (m.get(v) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value, n]) => ({ value, n }));
  };
  return {
    brands: count((o) => o.brands),
    refrigerants: count((o) => o.refrigerants),
    suppliers: count((o) => o.suppliers),
    cities: count((o) => (o.city ? [o.city.trim()] : [])),
    orgs: facts.map((o) => ({ id: o.id, name: o.name, status: o.status })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}
