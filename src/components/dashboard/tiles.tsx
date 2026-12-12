/**
 * Tuiles du tableau de bord (composants serveur). Chacune charge ses propres chiffres ;
 * la page les affiche au fil de l'eau (Suspense), la plus lente ne bloque pas les autres.
 */
import Link from "@/components/link";
import type { ReactNode } from "react";
import { euros } from "@/lib/catalog";
import { addDays, formatIsoDate, formatTime, localDate, zonedToUtc } from "@/lib/dates";
import { can } from "@/lib/permissions";
import type { TileKey } from "@/lib/dashboard";
import { tileDef } from "@/lib/dashboard";
import { salesFor, treasuryFor } from "@/lib/dashboard-data";
import { OPPORTUNITY_KINDS } from "@/lib/opportunities";
import type { Ctx } from "@/server/clients";
import { listInterventions } from "@/server/interventions";
import { listOpportunities } from "@/server/opportunities";
import { leakAlerts } from "@/server/equipments";
import { listContracts } from "@/server/contracts";
import { listJobs } from "@/server/jobs";
import { stockOverview } from "@/server/stock";
import { Icon, cx } from "../ui";
import { BarChart } from "./bar-chart";
import { CountUp } from "./count-up";
import { Ring, Sparkline, SplitBar } from "./mini-charts";

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const monthLabel = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1];

export function TileFrame({ tile, href, children, tone = "plain" }: { tile: TileKey; href?: string; children: ReactNode; tone?: "plain" | "warn" }) {
  const def = tileDef(tile)!;
  const body = (
    <>
      <p className="flex items-center justify-between gap-2 text-sm font-medium text-slate-500">
        <span>{def.label}</span>
        {href && <Icon name="chevron" className="size-4 shrink-0 text-slate-400" />}
      </p>
      <div className="mt-1">{children}</div>
    </>
  );
  const cls = cx(
    "block h-full glass rounded-2xl bg-white p-4 shadow-sm ring-1",
    tone === "warn" ? "ring-amber-300" : "ring-slate-200/70",
    href && "transition hover:ring-brand-300 active:bg-slate-50",
  );
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <section className={cls}>{body}</section>
  );
}

function Big({ children }: { children: ReactNode }) {
  return <p className="text-[26px] font-bold leading-tight tabular-nums text-ink [font-stretch:108%]">{children}</p>;
}
function Sub({ children }: { children: ReactNode }) {
  return <p className="mt-1 text-sm text-slate-600">{children}</p>;
}

export function TileSkeleton({ tile }: { tile: TileKey }) {
  const def = tileDef(tile)!;
  return (
    <div className="h-full glass rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70" aria-busy="true">
      <p className="text-sm font-medium text-slate-500">{def.label}</p>
      <div className="mt-2 h-8 w-32 animate-pulse rounded-lg bg-slate-100" />
      <div className="mt-2 h-4 w-44 animate-pulse rounded bg-slate-100" />
    </div>
  );
}

export async function Tile({ tile, ctx, tz }: { tile: TileKey; ctx: Ctx; tz: string }) {
  switch (tile) {
    case "ca": {
      const { invoices, today } = await salesFor(ctx);
      if (!invoices) return null;
      const ly = invoices.lastYearMonthHtCents;
      const delta = ly > 0 ? Math.round(((invoices.monthHtCents - ly) / ly) * 100) : null;
      return (
        <TileFrame tile={tile} href="/factures">
          <Big>
            <CountUp value={invoices.monthHtCents} kind="euros" />
          </Big>
          <Sub>
            {delta === null ? (
              <>Rien de facturé en {monthLabel(today.slice(0, 7))} l&apos;an dernier.</>
            ) : (
              <>
                <span className="font-bold tabular-nums">
                  {delta >= 0 ? "+" : ""}
                  {delta} %
                </span>{" "}
                par rapport à {monthLabel(today.slice(0, 7))} {Number(today.slice(0, 4)) - 1} ({euros(ly)}).
              </>
            )}
          </Sub>
          <p className="mt-1 text-xs text-slate-500">Depuis janvier : {euros(invoices.yearHtCents)} HT</p>
          <Sparkline values={invoices.months.map((m) => m.htCents)} />
        </TileFrame>
      );
    }
    case "encaisse": {
      const { invoices } = await salesFor(ctx);
      if (!invoices) return null;
      return (
        <TileFrame tile={tile} href="/factures?statut=payees">
          <Big>
            <CountUp value={invoices.collectedMonthCents} kind="euros" />
          </Big>
          <Sub>Règlements clients enregistrés ce mois-ci (TTC).</Sub>
        </TileFrame>
      );
    }
    case "a_encaisser": {
      const { invoices } = await salesFor(ctx);
      if (!invoices) return null;
      return (
        <TileFrame tile={tile} href={invoices.overdueCount ? "/factures?statut=en-retard" : "/factures?statut=a-encaisser"} tone={invoices.overdueCount ? "warn" : "plain"}>
          <Big>
            <CountUp value={invoices.receivableCents} kind="euros" />
          </Big>
          <Sub>
            {invoices.overdueCount ? (
              <>
                dont <span className="font-bold text-amber-800">{euros(invoices.overdueCents)} en retard</span> ({invoices.overdueCount} facture{invoices.overdueCount > 1 ? "s" : ""})
              </>
            ) : (
              "Aucune facture en retard."
            )}
          </Sub>
          <SplitBar
            parts={[
              { value: invoices.receivableCents - invoices.overdueCents, color: "#1690c7", label: "À échéance" },
              { value: invoices.overdueCents, color: "#f0a43a", label: "En retard" },
            ]}
          />
        </TileFrame>
      );
    }
    case "tresorerie": {
      const t = await treasuryFor(ctx);
      if (t.balance === null) {
        return (
          <TileFrame tile={tile} href="/tresorerie">
            <p className="font-bold text-ink">Saisissez votre solde bancaire</p>
            <Sub>Les prévisions des 13 prochaines semaines partent de là.</Sub>
          </TileFrame>
        );
      }
      const negative = t.lowest.cents < 0;
      return (
        <TileFrame tile={tile} href="/tresorerie" tone={negative ? "warn" : "plain"}>
          <Big>
            <CountUp value={t.estimatedTodayCents} kind="euros" />
          </Big>
          <Sub>
            Point bas :{" "}
            <span className={cx("font-bold tabular-nums", negative && "text-amber-800")}>
              {euros(t.lowest.cents)}
            </span>{" "}
            le {formatIsoDate(t.lowest.on, "medium")}
            {negative && " (découvert)"}
          </Sub>
          <p className="mt-1 text-xs text-slate-500">Solde saisi le {formatIsoDate(t.balanceOn, "medium")}</p>
          <Sparkline values={[t.estimatedTodayCents, ...t.weeks.map((w) => w.balanceCents)]} dashed />
        </TileFrame>
      );
    }
    case "devis_a_valider":
    case "devis_en_attente":
    case "devis_a_facturer": {
      const { quotes } = await salesFor(ctx);
      if (!quotes) return null;
      const v = tile === "devis_a_valider" ? quotes.drafts : tile === "devis_en_attente" ? quotes.pending : quotes.toInvoice;
      const stage = tile === "devis_a_valider" ? "a_valider" : tile === "devis_en_attente" ? "envoye" : "signe";
      return (
        <TileFrame tile={tile} href={`/pipeline#${stage}`}>
          <Big>
            <CountUp value={v.count} kind="int" /> <span className="text-base font-medium text-slate-500">devis</span>
          </Big>
          <Sub>{v.count ? `${euros(v.htCents)} HT` : "Rien en attente."}</Sub>
          {tile === "devis_en_attente" && quotes.expired.count > 0 && (
            <p className="mt-1 text-xs text-slate-500">
              + {quotes.expired.count} expiré{quotes.expired.count > 1 ? "s" : ""} ({euros(quotes.expired.htCents)} HT)
            </p>
          )}
        </TileFrame>
      );
    }
    case "signature": {
      const { quotes } = await salesFor(ctx);
      if (!quotes) return null;
      const rate = quotes.issued90 ? Math.round((quotes.signed90 / quotes.issued90) * 100) : null;
      return (
        <TileFrame tile={tile} href="/pipeline">
          <div className="flex items-center justify-between gap-3">
            <Big>{rate === null ? "—" : <CountUp value={rate} kind="pct" />}</Big>
            {rate !== null && <Ring pct={rate} />}
          </div>
          <Sub>{quotes.issued90 ? `${quotes.signed90} signé${quotes.signed90 > 1 ? "s" : ""} sur ${quotes.issued90} émis en 90 jours.` : "Aucun devis émis ces 90 derniers jours."}</Sub>
          {quotes.signedHt90Cents > 0 && <p className="mt-1 text-xs text-slate-500">{euros(quotes.signedHt90Cents)} HT signés</p>}
        </TileFrame>
      );
    }
    case "ca_12_mois": {
      const { invoices } = await salesFor(ctx);
      if (!invoices) return null;
      const total = invoices.months.reduce((s, m) => s + m.htCents, 0);
      return (
        <TileFrame tile={tile}>
          <p className="text-sm text-slate-600">
            <span className="font-bold tabular-nums text-ink">{euros(total)}</span> HT sur les 12 derniers mois
          </p>
          <BarChart
            label="Chiffre d'affaires HT par mois"
            bars={invoices.months.map((m) => ({ key: m.month, label: monthLabel(m.month), title: `${monthLabel(m.month)} ${m.month.slice(0, 4)}`, cents: m.htCents }))}
          />
        </TileFrame>
      );
    }
    case "planning": {
      const day = localDate(tz);
      const items = await listInterventions(ctx, { from: zonedToUtc(`${day}T00:00`, tz), to: zonedToUtc(`${addDays(day, 1)}T00:00`, tz) }).catch(() => []);
      return (
        <TileFrame tile={tile} href="/planning">
          {items.length === 0 ? (
            <Sub>Aucune intervention prévue aujourd&apos;hui.</Sub>
          ) : (
            <ul className="mt-1 divide-y divide-slate-100">
              {items.slice(0, 6).map((i) => (
                <li key={i.id} className="flex gap-3 py-2">
                  <span className="w-12 shrink-0 text-sm font-bold tabular-nums text-ink">{i.scheduledStart ? formatTime(i.scheduledStart, tz) : "—"}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-ink">{i.clientName}</span>
                    <span className="block truncate text-sm text-slate-600">
                      {i.title}
                      {i.siteCity ? `, ${i.siteCity}` : ""}
                    </span>
                  </span>
                  <span className="hidden shrink-0 text-sm text-slate-500 sm:block">{i.technicians.map((t) => t.name.split(" ")[0]).join(", ")}</span>
                </li>
              ))}
              {items.length > 6 && <li className="pt-2 text-sm text-slate-500">et {items.length - 6} autre(s)</li>}
            </ul>
          )}
        </TileFrame>
      );
    }
    case "relances": {
      const { items } = await listOpportunities(ctx);
      return (
        <TileFrame tile={tile} href="/relances">
          <Big>
            {items.length} <span className="text-base font-medium text-slate-500">client{items.length > 1 ? "s" : ""}</span>
          </Big>
          <ul className="mt-1 space-y-0.5 text-sm text-slate-600">
            {OPPORTUNITY_KINDS.map((k) => ({ k, n: items.filter((i) => i.kind === k.key).length }))
              .filter((x) => x.n > 0)
              .map(({ k, n }) => (
                <li key={k.key} className="flex justify-between gap-2">
                  <span className="truncate">{k.label}</span>
                  <span className="font-bold tabular-nums text-ink">{n}</span>
                </li>
              ))}
          </ul>
        </TileFrame>
      );
    }
    case "etancheite": {
      const { rows, today } = await leakAlerts(ctx);
      const late = rows.filter((r) => r.nextLeakCheckOn && r.nextLeakCheckOn < today).length;
      return (
        <TileFrame tile={tile} href="/parc?filtre=a-controler" tone={late ? "warn" : "plain"}>
          <Big>
            {rows.length} <span className="text-base font-medium text-slate-500">appareil{rows.length > 1 ? "s" : ""}</span>
          </Big>
          <Sub>{rows.length === 0 ? "Aucun contrôle à prévoir ce mois-ci." : late ? `dont ${late} en retard` : "à contrôler dans le mois"}</Sub>
        </TileFrame>
      );
    }
    case "contrats": {
      const { counts } = await listContracts(ctx);
      return (
        <TileFrame tile={tile} href={counts.visites ? "/contrats?filtre=visites" : "/contrats?filtre=a-facturer"}>
          <ul className="space-y-1 text-[15px]">
            <li className="flex justify-between gap-2">
              <span>Visites à planifier</span>
              <span className="font-bold tabular-nums">{counts.visites}</span>
            </li>
            <li className="flex justify-between gap-2">
              <span>Factures à préparer</span>
              <span className="font-bold tabular-nums">{counts.factures}</span>
            </li>
          </ul>
        </TileFrame>
      );
    }
    case "chantiers": {
      const rows = await listJobs(ctx, { filter: "en-cours" });
      const sold = rows.reduce((s, r) => s + r.result.soldHtCents, 0);
      const costs = rows.reduce((s, r) => s + r.result.costs.totalCents, 0);
      const rate = sold > 0 ? Math.round(((sold - costs) / sold) * 100) : null;
      return (
        <TileFrame tile={tile} href="/chantiers">
          <Big>{rate === null ? "—" : `${rate} %`}</Big>
          <Sub>{rows.length ? `${euros(sold - costs)} de marge sur ${euros(sold)} vendus (${rows.length} chantier${rows.length > 1 ? "s" : ""}).` : "Aucun chantier en cours."}</Sub>
        </TileFrame>
      );
    }
    case "stock": {
      const items = await stockOverview(ctx);
      const low = items.filter((i) => i.alert);
      return (
        <TileFrame tile={tile} href="/stock" tone={low.length ? "warn" : "plain"}>
          <Big>
            {low.length} <span className="text-base font-medium text-slate-500">article{low.length > 1 ? "s" : ""}</span>
          </Big>
          <Sub>{low.length ? low.slice(0, 2).map((i) => i.name).join(", ") + (low.length > 2 ? "…" : "") : "Tout est au-dessus du minimum."}</Sub>
        </TileFrame>
      );
    }
  }
}

/** Ce que la tuile signale quand un droit manque (ne devrait pas arriver : la liste est filtrée). */
export function tileAllowed(tile: TileKey, ctx: Ctx): boolean {
  return tileDef(tile)!.anyOf.some((p) => can(ctx, p));
}
