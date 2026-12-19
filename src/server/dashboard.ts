/**
 * Tableau de bord : chiffres de vente (une seule transaction, requêtes agrégées) et disposition
 * des tuiles propre à chaque membre.
 */
import { and, eq, sql } from "drizzle-orm";
import { getDb, withTenant } from "@/db";
import { memberships } from "@/db/schema";
import { can } from "@/lib/permissions";
import { addDays, localDate } from "@/lib/dates";
import { availableTiles, resolveLayout, type TileKey } from "@/lib/dashboard";
import type { Ctx } from "./clients";

// ─── Disposition ──────────────────────────────────────────────────────────

export async function getLayout(ctx: Ctx): Promise<TileKey[]> {
  const db = await getDb();
  const [row] = await db
    .select({ tiles: memberships.dashboardTiles })
    .from(memberships)
    .where(and(eq(memberships.orgId, ctx.orgId), eq(memberships.userId, ctx.userId)));
  return resolveLayout(row?.tiles ?? null, ctx.permissions);
}

/** `keys` : tuiles affichées dans l'ordre ; null = revenir à la disposition par défaut. */
export async function saveLayout(ctx: Ctx, keys: string[] | null): Promise<void> {
  const allowed = new Set<string>(availableTiles(ctx.permissions).map((t) => t.key));
  const clean = keys === null ? null : keys.filter((k, i, a) => allowed.has(k) && a.indexOf(k) === i).slice(0, 30);
  const db = await getDb();
  await db
    .update(memberships)
    .set({ dashboardTiles: clean })
    .where(and(eq(memberships.orgId, ctx.orgId), eq(memberships.userId, ctx.userId)));
}

// ─── Chiffres de vente ────────────────────────────────────────────────────

export type SalesFigures = {
  today: string;
  invoices: null | {
    monthHtCents: number;
    lastYearMonthHtCents: number;
    yearHtCents: number;
    collectedMonthCents: number;
    receivableCents: number;
    overdueCents: number;
    overdueCount: number;
    months: { month: string; htCents: number }[];
    /** Les mêmes 12 mois, un an plus tôt (comparaison sur le graphique). */
    monthsPrev: { month: string; htCents: number }[];
  };
  quotes: null | {
    drafts: { count: number; htCents: number };
    pending: { count: number; htCents: number };
    expired: { count: number; htCents: number };
    toInvoice: { count: number; htCents: number };
    issued90: number;
    signed90: number;
    signedHt90Cents: number;
    issuedHt90Cents: number;
  };
};

const n = (v: unknown) => Number(v ?? 0);

export async function salesFigures(ctx: Ctx): Promise<SalesFigures> {
  const seeInvoices = can(ctx, "factures.voir");
  const seeQuotes = can(ctx, "devis.voir");
  return withTenant(ctx.orgId, async (tx) => {
    const tzRows = (await tx.execute(sql`select timezone from organizations where id = ${ctx.orgId}`)) as unknown as { rows: { timezone: string }[] };
    const today = localDate(tzRows.rows[0]?.timezone ?? "Europe/Paris");
    const monthStart = `${today.slice(0, 7)}-01`;
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const lastYear = String(Number(today.slice(0, 4)) - 1);
    const lyStart = `${lastYear}${monthStart.slice(4)}`;
    const lyEnd = `${lastYear}${today.slice(4)}`;
    const first12 = (() => {
      const [y, m] = today.split("-").map(Number);
      const d = new Date(Date.UTC(y, m - 1 - 11, 1));
      return d.toISOString().slice(0, 10);
    })();
    const first24 = `${Number(first12.slice(0, 4)) - 1}${first12.slice(4)}`;

    let invoices: SalesFigures["invoices"] = null;
    if (seeInvoices) {
      // Chiffre d'affaires : factures et acomptes émis, moins les avoirs (HT, date d'émission).
      const signed = sql`case when type = 'avoir' then -total_ht_cents else total_ht_cents end`;
      // Retard : seulement la part du client (une prime avancée a son propre délai de versement).
      const clientLeft = sql`(total_ttc_cents - credited_cents - deduction_cents - prime_cents - (paid_cents - prime_paid_cents))`;
      const sales = (await tx.execute(sql`
        select
          coalesce(sum(${signed}) filter (where issue_date >= ${monthStart}), 0) as month,
          coalesce(sum(${signed}) filter (where issue_date between ${lyStart} and ${lyEnd}), 0) as ly,
          coalesce(sum(${signed}) filter (where issue_date >= ${yearStart}), 0) as year,
          coalesce(sum(greatest(total_ttc_cents - credited_cents - deduction_cents - paid_cents, 0)) filter (where type <> 'avoir'), 0) as receivable,
          coalesce(sum(greatest(${clientLeft}, 0)) filter (where type <> 'avoir' and due_date < ${today}), 0) as overdue,
          count(*) filter (where type <> 'avoir' and due_date < ${today} and ${clientLeft} > 0) as overdue_count
        from documents
        where deleted_at is null and status <> 'brouillon' and type in ('facture', 'acompte', 'avoir')`)) as unknown as { rows: Record<string, unknown>[] };
      const s = sales.rows[0] ?? {};
      const months = (await tx.execute(sql`
        select to_char(issue_date, 'YYYY-MM') as month, coalesce(sum(${signed}), 0) as ht
        from documents
        where deleted_at is null and status <> 'brouillon' and type in ('facture', 'acompte', 'avoir') and issue_date >= ${first24}
        group by 1`)) as unknown as { rows: { month: string; ht: unknown }[] };
      const collected = (await tx.execute(sql`
        select coalesce(sum(p.amount_cents), 0) as total
        from document_payments p join documents d on d.id = p.document_id
        where p.deleted_at is null and p.cancelled_at is null and d.deleted_at is null and p.paid_on >= ${monthStart}`)) as unknown as { rows: { total: unknown }[] };
      const byMonth = new Map(months.rows.map((r) => [r.month, n(r.ht)]));
      const list: { month: string; htCents: number }[] = [];
      const prev: { month: string; htCents: number }[] = [];
      for (let k = 0; k < 12; k++) {
        const [y, m] = first12.split("-").map(Number);
        const key = new Date(Date.UTC(y, m - 1 + k, 1)).toISOString().slice(0, 7);
        const pkey = new Date(Date.UTC(y - 1, m - 1 + k, 1)).toISOString().slice(0, 7);
        list.push({ month: key, htCents: byMonth.get(key) ?? 0 });
        prev.push({ month: pkey, htCents: byMonth.get(pkey) ?? 0 });
      }
      invoices = {
        monthHtCents: n(s.month),
        lastYearMonthHtCents: n(s.ly),
        yearHtCents: n(s.year),
        collectedMonthCents: n(collected.rows[0]?.total),
        receivableCents: n(s.receivable),
        overdueCents: n(s.overdue),
        overdueCount: n(s.overdue_count),
        months: list,
        monthsPrev: prev,
      };
    }

    let quotes: SalesFigures["quotes"] = null;
    if (seeQuotes) {
      const since = addDays(today, -90);
      const q = (await tx.execute(sql`
        select
          count(*) filter (where status = 'brouillon') as drafts,
          coalesce(sum(total_ht_cents) filter (where status = 'brouillon'), 0) as drafts_ht,
          count(*) filter (where status = 'finalise' and (valid_until is null or valid_until >= ${today})) as pending,
          coalesce(sum(total_ht_cents) filter (where status = 'finalise' and (valid_until is null or valid_until >= ${today})), 0) as pending_ht,
          count(*) filter (where status = 'finalise' and valid_until < ${today}) as expired,
          coalesce(sum(total_ht_cents) filter (where status = 'finalise' and valid_until < ${today}), 0) as expired_ht,
          count(*) filter (where status = 'accepte' and not invoiced) as to_invoice,
          coalesce(sum(total_ht_cents) filter (where status = 'accepte' and not invoiced), 0) as to_invoice_ht,
          -- Taux de signature par affaire : les versions d'un même devis comptent une fois,
          -- les devis annulés (sans suite) ne comptent pas.
          count(distinct affaire) filter (where status <> 'brouillon' and coalesce(closed_reason, '') <> 'annule' and issue_date >= ${since}) as issued90,
          count(distinct affaire) filter (where status = 'accepte' and issue_date >= ${since}) as signed90,
          (select coalesce(sum(m), 0) from (
            select max(total_ht_cents) as m from documents d2
            where d2.deleted_at is null and d2.type = 'devis' and d2.status <> 'brouillon' and coalesce(d2.closed_reason, '') <> 'annule' and d2.issue_date >= ${since}
            group by coalesce(d2.variant_group_id, d2.id)
          ) g) as issued_ht90,
          coalesce(sum(total_ht_cents) filter (where status = 'accepte' and issue_date >= ${since}), 0) as signed_ht90
        from (
          select d.*, coalesce(d.variant_group_id, d.id) as affaire,
            (d.imported_invoiced or exists (select 1 from documents f where f.source_id = d.id and f.type = 'facture' and f.status <> 'brouillon' and f.deleted_at is null)) as invoiced
          from documents d where d.deleted_at is null and d.type = 'devis'
        ) x`)) as unknown as { rows: Record<string, unknown>[] };
      const r = q.rows[0] ?? {};
      quotes = {
        drafts: { count: n(r.drafts), htCents: n(r.drafts_ht) },
        pending: { count: n(r.pending), htCents: n(r.pending_ht) },
        expired: { count: n(r.expired), htCents: n(r.expired_ht) },
        toInvoice: { count: n(r.to_invoice), htCents: n(r.to_invoice_ht) },
        issued90: n(r.issued90),
        signed90: n(r.signed90),
        issuedHt90Cents: n(r.issued_ht90),
        signedHt90Cents: n(r.signed_ht90),
      };
    }
    return { today, invoices, quotes };
  });
}

// ─── Déjà traité aujourd'hui (lecture seule) ──────────────────────────────

export type DoneItem = { at: string; label: string };

/**
 * Ce qui a été bouclé aujourd'hui dans l'entreprise : devis et factures émis, règlements enregistrés,
 * relances envoyées. Simple lecture de ce qui existe déjà, pour fermer la boucle « À traiter ».
 */
export async function doneToday(ctx: Ctx, tz: string): Promise<DoneItem[]> {
  const seeQuotes = can(ctx, "devis.voir");
  const seeInvoices = can(ctx, "factures.voir");
  if (!seeQuotes && !seeInvoices) return [];
  const today = localDate(tz);
  return withTenant(ctx.orgId, async (tx) => {
    const types = [seeQuotes && "devis", seeInvoices && "facture", seeInvoices && "acompte", seeInvoices && "avoir"].filter(Boolean) as string[];
    const docs = (await tx.execute(sql`
      select d.type, d.number, d.finalized_at as at, c.display_name as client
      from documents d join clients c on c.id = d.client_id
      where d.deleted_at is null and d.status <> 'brouillon' and d.finalized_at is not null
        and (d.finalized_at at time zone ${tz})::date = ${today}::date
        and d.type in (${sql.join(types.map((t) => sql`${t}`), sql`, `)})
      order by d.finalized_at desc limit 12`)) as unknown as { rows: { type: string; number: string | null; at: Date | string; client: string }[] };
    const pays = seeInvoices
      ? ((await tx.execute(sql`
      select p.amount_cents as cents, p.created_at as at, c.display_name as client
      from document_payments p join documents d on d.id = p.document_id join clients c on c.id = d.client_id
      where p.deleted_at is null and p.cancelled_at is null and d.deleted_at is null
        and (p.created_at at time zone ${tz})::date = ${today}::date
      order by p.created_at desc limit 8`)) as unknown as { rows: { cents: unknown; at: Date | string; client: string }[] }).rows
      : [];
    const iso = (v: Date | string) => (v instanceof Date ? v : new Date(v)).toISOString();
    const word: Record<string, string> = { devis: "Devis", facture: "Facture", acompte: "Facture d'acompte", avoir: "Avoir" };
    const verb: Record<string, string> = { devis: "envoyé à", facture: "émise", acompte: "émise", avoir: "émis" };
    const items: DoneItem[] = [
      ...docs.rows.map((r) => ({ at: iso(r.at), label: `${word[r.type] ?? r.type} ${r.number ?? ""} ${verb[r.type] ?? ""}${r.type === "devis" ? " " : " · "}${r.client}`.replace(/\s+/g, " ") })),
      ...pays.map((r) => ({ at: iso(r.at), label: `Règlement de ${(n(r.cents) / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" })} · ${r.client}` })),
    ];
    return items.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 8);
  });
}
