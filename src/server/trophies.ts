/**
 * Trophées : calcul (tâche du soir et ouverture de la page), attribution sans doublon,
 * alerte au patron.
 */
import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { memberships, trophies } from "@/db/schema";
import { localDate } from "@/lib/dates";
import { CA_TROPHIES, caProgress, trophyDef } from "@/lib/trophies";
import { notify, safely } from "./notifications";

type Q<T> = { rows: T[] } | T[];
const rowsOf = <T>(r: Q<T>): T[] => (Array.isArray(r) ? r : r.rows);

export type TrophyStats = { revenueYearCents: number; year: number; signedOnline: boolean; interventionsDone: number; activeContracts: number; quarterClean: number | null; oneYear: boolean };

function previousQuarter(today: string): { from: string; to: string; code: number } {
  const [y, m] = today.split("-").map(Number);
  const q = Math.floor((m - 1) / 3); // trimestre en cours, 0..3
  const py = q === 0 ? y - 1 : y;
  const pq = q === 0 ? 3 : q - 1;
  const fromM = pq * 3 + 1;
  const from = `${py}-${String(fromM).padStart(2, "0")}-01`;
  const toDate = new Date(Date.UTC(py, fromM - 1 + 3, 0));
  return { from, to: toDate.toISOString().slice(0, 10), code: py * 10 + pq + 1 };
}

export async function trophyStats(orgId: string, today: string): Promise<TrophyStats> {
  const db = await getDb();
  const year = Number(today.slice(0, 4));
  const pq = previousQuarter(today);
  const [r] = rowsOf(
    (await db.execute(sql`
      select
        (select coalesce(sum(case when d.type = 'avoir' then -d.total_ht_cents else d.total_ht_cents end), 0)::bigint from documents d
          where d.org_id = ${orgId} and d.deleted_at is null and d.type in ('facture', 'acompte', 'avoir') and d.status <> 'brouillon'
            and d.issue_date >= ${`${year}-01-01`}::date and d.issue_date <= ${today}::date) as rev,
        exists(select 1 from document_signatures s where s.org_id = ${orgId} and s.via = 'lien') as online,
        (select count(*)::int from interventions i where i.org_id = ${orgId} and i.deleted_at is null and i.status = 'terminee') as done,
        (select count(*)::int from maintenance_contracts mc where mc.org_id = ${orgId} and mc.deleted_at is null and mc.status = 'actif') as contracts,
        (select count(*)::int from documents d where d.org_id = ${orgId} and d.deleted_at is null and d.type in ('facture', 'acompte') and d.status = 'finalise'
          and d.due_date between ${pq.from}::date and ${pq.to}::date) as q_count,
        (select count(*)::int from documents d where d.org_id = ${orgId} and d.deleted_at is null and d.type in ('facture', 'acompte') and d.status = 'finalise'
          and d.due_date between ${pq.from}::date and ${pq.to}::date
          and (d.total_ttc_cents - d.credited_cents - d.deduction_cents - d.paid_cents > 0
            or coalesce((select max(p.paid_on) from document_payments p where p.document_id = d.id and p.cancelled_at is null), d.due_date) > d.due_date)) as q_late,
        (select o.created_at <= now() - interval '1 year' from organizations o where o.id = ${orgId}) as one_year`)) as unknown as Q<Record<string, unknown>>,
  );
  return {
    revenueYearCents: Number(r.rev),
    year,
    signedOnline: !!r.online,
    interventionsDone: Number(r.done),
    activeContracts: Number(r.contracts),
    quarterClean: Number(r.q_count) >= 3 && Number(r.q_late) === 0 ? pq.code : null,
    oneYear: !!r.one_year,
  };
}

/** Attribue les trophées mérités et prévient le patron des nouveaux. Renvoie les nouveaux. */
export async function evaluateTrophies(orgId: string, tz: string, now = new Date()): Promise<{ key: string; year: number }[]> {
  const today = localDate(tz, now);
  const s = await trophyStats(orgId, today);
  const earned: { key: string; year: number }[] = [];
  for (const t of CA_TROPHIES) if (s.revenueYearCents >= t.amountCents!) earned.push({ key: t.key, year: s.year });
  if (s.signedOnline) earned.push({ key: "devis_en_ligne", year: 0 });
  if (s.interventionsDone >= 100) earned.push({ key: "interventions_100", year: 0 });
  if (s.activeContracts >= 20) earned.push({ key: "contrats_20", year: 0 });
  if (s.quarterClean) earned.push({ key: "trimestre_sans_retard", year: s.quarterClean });
  if (s.oneYear) earned.push({ key: "un_an", year: 0 });
  if (earned.length === 0) return [];
  const db = await getDb();
  const added = await db
    .insert(trophies)
    .values(earned.map((e) => ({ orgId, key: e.key, year: e.year })))
    .onConflictDoNothing()
    .returning({ key: trophies.key, year: trophies.year });
  if (added.length) {
    await safely(async () => {
      const owners = await db
        .select({ id: memberships.userId })
        .from(memberships)
        .where(and(eq(memberships.orgId, orgId), eq(memberships.role, "proprietaire"), eq(memberships.active, true)));
      // Un seul message : le plus beau des nouveaux trophées (le dernier palier atteint).
      const best = [...added].sort((a, b) => (trophyDef(b.key)?.amountCents ?? 0) - (trophyDef(a.key)?.amountCents ?? 0))[0];
      const def = trophyDef(best.key)!;
      await notify({
        type: "trophee",
        orgId,
        to: owners.map((o) => o.id),
        title: `Nouveau trophée : ${def.label}`,
        body: added.length > 1 ? `Et ${added.length - 1} autre${added.length > 2 ? "s" : ""}. Bravo à toute l'équipe !` : `${def.hint}. Bravo à toute l'équipe !`,
        url: "/trophees",
        dedupeKey: `trophee:${best.key}:${best.year}`,
      });
    });
  }
  return added;
}

export async function orgTrophies(orgId: string) {
  const db = await getDb();
  return db.select().from(trophies).where(eq(trophies.orgId, orgId)).orderBy(desc(trophies.achievedAt));
}

export async function trophyPage(orgId: string, tz: string) {
  await evaluateTrophies(orgId, tz);
  const today = localDate(tz);
  const [stats, list] = await Promise.all([trophyStats(orgId, today), orgTrophies(orgId)]);
  return { stats, list, progress: caProgress(stats.revenueYearCents) };
}
