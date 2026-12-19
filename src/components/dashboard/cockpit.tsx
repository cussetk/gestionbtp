/**
 * Tableau de bord (refonte v1) : la journée en bandes par personne, une seule liste « À traiter »,
 * l'argent sur une bande, l'année mois par mois. Composants serveur, dessin en SVG/HTML natif.
 * Tout est lu dans les données existantes ; rien n'est modifié ici.
 */
import Link from "@/components/link";
import type { CSSProperties, ReactNode } from "react";
import { euros } from "@/lib/catalog";
import { addDays, formatIsoDate, formatTime, localDate, weekStart, zonedToUtc } from "@/lib/dates";
import { can } from "@/lib/permissions";
import type { TileKey } from "@/lib/dashboard";
import { interventionTypeLabel } from "@/lib/fluids";
import { salesFor, treasuryFor } from "@/lib/dashboard-data";
import type { Ctx } from "@/server/clients";
import { listInterventions, type PlanningItem } from "@/server/interventions";
import { listOpportunities } from "@/server/opportunities";
import { leakAlerts } from "@/server/equipments";
import { listContracts } from "@/server/contracts";
import { listJobs } from "@/server/jobs";
import { stockOverview } from "@/server/stock";
import { complianceAlerts, isFieldMember, listLeaves, pendingLeaveCount, teamMembers } from "@/server/hr";
import { bookingConflictList } from "@/server/assets";
import { doneToday } from "@/server/dashboard";
import { ActionItem, Chip, Icon, Panel, cx, type IconName, type Tone } from "../ui";

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const monthLabel = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1];
const plural = (n: number, s: string, p = `${s}s`) => (n > 1 ? p : s);

/** Couleur d'un type d'intervention (palette validée, lisible par les daltoniens). */
export function typeColor(type: string): string {
  if (type === "entretien" || type === "visite") return "var(--color-t-entretien)";
  if (type === "depannage") return "var(--color-t-depannage)";
  if (type === "installation" || type === "mise_en_service" || type === "demontage") return "var(--color-t-installation)";
  if (type === "controle_etancheite") return "var(--color-t-controle)";
  return "#64748b";
}

const TYPE_LEGEND = [
  { key: "entretien", label: "Entretien" },
  { key: "depannage", label: "Dépannage" },
  { key: "installation", label: "Installation" },
  { key: "controle_etancheite", label: "Contrôle d'étanchéité" },
];

/** Heure décimale (ex. 10,67 pour 10 h 40) dans le fuseau de l'entreprise. */
export function hourIn(at: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h + m / 60;
}

const hh = (h: number) => `${Math.floor(h)} h${Math.round((h % 1) * 60) ? ` ${String(Math.round((h % 1) * 60)).padStart(2, "0")}` : ""}`;

// ─── La journée en bandes ────────────────────────────────────────────────

export type Lane = { id: string; name: string; role: string; loadPct: number | null; items: PlanningItem[] };

export type DayData = { today: string; nowH: number; lanes: Lane[]; all: PlanningItem[]; unscheduled: PlanningItem[]; weekLoadPct: number | null };

/** Charge planifiée de la semaine : minutes prévues / 40 h (lecture du planning, rien n'est enregistré). */
function minutesOf(i: PlanningItem): number {
  if (!i.scheduledStart || !i.scheduledEnd) return 60;
  return Math.max(0, (new Date(i.scheduledEnd).getTime() - new Date(i.scheduledStart).getTime()) / 60000);
}

export async function loadDay(ctx: Ctx, tz: string): Promise<DayData> {
  const today = localDate(tz);
  const monday = weekStart(today);
  const [week, unscheduled, members] = await Promise.all([
    listInterventions(ctx, { from: zonedToUtc(`${monday}T00:00`, tz), to: zonedToUtc(`${addDays(monday, 7)}T00:00`, tz) }).catch(() => [] as PlanningItem[]),
    can(ctx, "planning.tous") ? listInterventions(ctx, { unscheduled: true }).catch(() => [] as PlanningItem[]) : Promise.resolve([] as PlanningItem[]),
    teamMembers(ctx.orgId),
  ]);
  const live = week.filter((i) => i.status !== "annulee");
  const all = live.filter((i) => i.scheduledStart && localDate(tz, new Date(i.scheduledStart)) === today);
  const weekMinutes = new Map<string, number>();
  for (const i of live) for (const t of i.technicians) weekMinutes.set(t.id, (weekMinutes.get(t.id) ?? 0) + minutesOf(i));
  const people = members.filter((m) => m.active && (isFieldMember(m) || m.userId === ctx.userId || weekMinutes.has(m.userId)));
  people.sort((a, b) => (a.kind === b.kind ? (a.userId === ctx.userId ? 1 : b.userId === ctx.userId ? -1 : 0) : a.kind === "sous_traitant" ? 1 : -1));
  const lanes: Lane[] = people.map((m) => ({
    id: m.userId,
    name: m.fullName,
    role: m.userId === ctx.userId ? "Vous" : m.kind === "sous_traitant" ? "Sous-traitant" : "Technicien",
    loadPct: m.kind === "sous_traitant" ? null : Math.round(((weekMinutes.get(m.userId) ?? 0) / 2400) * 100),
    items: all.filter((i) => i.technicians.some((t) => t.id === m.userId)),
  }));
  const orphan = all.filter((i) => i.technicians.length === 0);
  if (orphan.length) lanes.push({ id: "none", name: "Non attribuées", role: "À affecter", loadPct: null, items: orphan });
  const field = lanes.filter((l) => l.loadPct !== null && l.role !== "Vous");
  const weekLoadPct = field.length ? Math.round(field.reduce((s, l) => s + (l.loadPct ?? 0), 0) / field.length) : null;
  return { today, nowH: hourIn(new Date(), tz), lanes, all, unscheduled, weekLoadPct };
}

type Status = "fait" | "en_cours" | "retard" | "a_venir";
function statusOf(i: PlanningItem, nowH: number, tz: string): Status {
  if (i.status === "terminee") return "fait";
  if (i.status === "en_cours") return "en_cours";
  if (i.scheduledStart && hourIn(new Date(i.scheduledStart), tz) + 0.25 < nowH) return "retard";
  return "a_venir";
}

function windowOf(day: DayData, tz: string): [number, number] {
  let h0 = 7;
  let h1 = 18;
  for (const i of day.all) {
    if (i.scheduledStart) h0 = Math.min(h0, Math.floor(hourIn(new Date(i.scheduledStart), tz)));
    if (i.scheduledEnd) h1 = Math.max(h1, Math.ceil(hourIn(new Date(i.scheduledEnd), tz)));
  }
  return [h0, Math.min(24, h1)];
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export function DayCounts({ day, tz, dark }: { day: DayData; tz: string; dark?: boolean }) {
  const st = day.all.map((i) => statusOf(i, day.nowH, tz));
  const cells = [
    { n: day.all.length, l: plural(day.all.length, "intervention") },
    { n: st.filter((s) => s === "fait").length, l: "terminées" },
    { n: st.filter((s) => s === "en_cours").length, l: "en cours" },
    { n: st.filter((s) => s === "a_venir" || s === "retard").length, l: "à venir" },
  ];
  if (dark) {
    return (
      <div className="grid grid-cols-3 gap-2">
        {cells.slice(1).map((c) => (
          <div key={c.l} className="rounded-xl bg-white/10 px-3 py-2">
            <span className="num block text-2xl leading-none">{c.n}</span>
            <span className="text-xs text-glacier-300">{c.l}</span>
          </div>
        ))}
      </div>
    );
  }
  return (
    <span className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-slate-600">
      {cells.map((c) => (
        <span key={c.l}>
          <span className="num mr-1 text-lg text-ink">{c.n}</span>
          {c.l}
        </span>
      ))}
    </span>
  );
}

/** Bandes horaires par personne, avec la ligne cuivre de l'heure. Grand écran : texte dans les blocs. */
export function DayLanes({ day, tz }: { day: DayData; tz: string }) {
  const [h0, h1] = windowOf(day, tz);
  const pct = (h: number) => ((Math.min(Math.max(h, h0), h1) - h0) / (h1 - h0)) * 100;
  const hours = Array.from({ length: h1 - h0 + 1 }, (_, k) => h0 + k);
  const showNow = day.nowH >= h0 && day.nowH <= h1;
  return (
    <div className="relative" data-testid="day-lanes">
      <div className="grid grid-cols-[11rem_minmax(0,1fr)] 2xl:grid-cols-[13rem_minmax(0,1fr)]">
        <span />
        <div className="relative h-6 text-xs text-slate-500">
          {hours.map((h) => (
            <span key={h} className={cx("absolute whitespace-nowrap tabular-nums", h === h1 ? "-translate-x-full" : "-translate-x-1/2", showNow && Math.abs(h - day.nowH) < 0.6 && "invisible")} style={{ left: `${pct(h)}%` }}>
              {h} h
            </span>
          ))}
          {showNow && (
            <span className="num absolute top-[-2px] z-10 -translate-x-1/2 rounded-md bg-copper-500 px-1.5 text-[13px] leading-5 text-white" style={{ left: `${pct(day.nowH)}%` }}>
              {hh(day.nowH)}
            </span>
          )}
        </div>
      </div>
      <div className="relative">
        {day.lanes.map((lane) => (
          <div key={lane.id} className="grid min-h-14 grid-cols-[11rem_minmax(0,1fr)] items-center border-t border-line first:border-t-0 2xl:grid-cols-[13rem_minmax(0,1fr)]">
            <div className="flex min-w-0 items-center gap-2.5 pr-3">
              <span className={cx("grid size-9 shrink-0 place-items-center rounded-full text-xs font-bold", lane.role === "Sous-traitant" ? "bg-slate-200 text-slate-700" : "bg-brand-50 text-brand-700")}>
                {lane.id === "none" ? <Icon name="alert" className="size-4" /> : initials(lane.name)}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold">{lane.name}</span>
                <span className="block truncate text-xs text-slate-500">{lane.role}</span>
                {lane.loadPct !== null && (
                  <span className="mt-1 flex items-center gap-1.5" title={`${lane.loadPct} % de la semaine planifiée`}>
                    <span className="h-1 w-16 overflow-hidden rounded-full bg-slate-200">
                      <span className={cx("block h-full rounded-full", lane.loadPct > 100 ? "bg-late" : "bg-brand-600")} style={{ width: `${Math.min(100, lane.loadPct)}%` }} />
                    </span>
                    <span className="text-[11px] tabular-nums text-slate-500">{lane.loadPct} %</span>
                  </span>
                )}
              </span>
            </div>
            <div className="relative h-[3.25rem] border-l border-line">
              {hours.slice(1, -1).map((h) => (
                <span key={h} aria-hidden className="absolute inset-y-0 border-l border-dashed border-line" style={{ left: `${pct(h)}%` }} />
              ))}
              {lane.items.map((i) => {
                const s = i.scheduledStart ? hourIn(new Date(i.scheduledStart), tz) : h0;
                const e = i.scheduledEnd ? hourIn(new Date(i.scheduledEnd), tz) : s + 1;
                const st = statusOf(i, day.nowH, tz);
                const c = typeColor(i.type);
                return (
                  <Link
                    key={i.id}
                    href={`/interventions/${i.id}`}
                    title={`${formatTime(i.scheduledStart!, tz)} · ${interventionTypeLabel(i.type)} · ${i.title} · ${i.clientName}`}
                    className={cx(
                      "absolute inset-y-1.5 overflow-hidden rounded-lg border-l-4 px-2 py-1 text-left leading-tight transition hover:z-10 hover:shadow-md",
                      st === "fait" && "opacity-60",
                      st === "en_cours" && "ring-2 ring-warn-fill",
                      st === "retard" && "ring-2 ring-late",
                    )}
                    style={{ left: `calc(${pct(s)}% + 2px)`, width: `calc(${Math.max(pct(e) - pct(s), 3)}% - 4px)`, borderLeftColor: c, background: `color-mix(in srgb, ${c} 12%, white)` }}
                  >
                    <span className="flex items-center gap-1.5 whitespace-nowrap">
                      <span className="num text-[15px]">{formatTime(i.scheduledStart!, tz).replace(":", "h")}</span>
                      {st === "fait" && (
                        <span className="tone-ok inline-flex items-center rounded px-1 text-[10px] font-bold">
                          <Icon name="check" className="size-3" /> Fait
                        </span>
                      )}
                      {st === "en_cours" && <span className="rounded bg-warn-fill px-1 text-[10px] font-bold text-white">En cours</span>}
                      {st === "retard" && <span className="tone-late rounded px-1 text-[10px] font-bold">En retard</span>}
                      <span className="truncate text-xs font-bold">{i.title}</span>
                    </span>
                    <span className="block truncate text-[11px] text-slate-600">
                      {i.clientName}
                      {i.siteCity ? ` · ${i.siteCity}` : ""}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
        {showNow && (
          <span aria-hidden className="pointer-events-none absolute inset-y-0 z-[5] w-0.5 bg-copper-500" style={{ left: `calc(11rem + (100% - 11rem) * ${pct(day.nowH) / 100})` }} />
        )}
      </div>
    </div>
  );
}

/** Version téléphone : barres sans texte sur fond bleu nuit, puis la prochaine intervention. */
export function DayLanesCompact({ day, tz }: { day: DayData; tz: string }) {
  const [h0, h1] = windowOf(day, tz);
  const pct = (h: number) => ((Math.min(Math.max(h, h0), h1) - h0) / (h1 - h0)) * 100;
  const showNow = day.nowH >= h0 && day.nowH <= h1;
  const ticks = [h0, Math.round(h0 + (h1 - h0) * 0.27), Math.round(h0 + (h1 - h0) * 0.55), Math.round(h0 + (h1 - h0) * 0.82), h1];
  return (
    <div className="relative mt-3">
      {day.lanes.map((lane) => (
        <div key={lane.id} className="grid h-7 grid-cols-[4rem_minmax(0,1fr)] items-center">
          <span className="truncate text-xs font-bold text-white/90">{lane.id === "none" ? "À affecter" : lane.name.split(" ")[0]}</span>
          <span className="relative h-3.5 rounded-full bg-white/10">
            {lane.items.map((i) => {
              const s = i.scheduledStart ? hourIn(new Date(i.scheduledStart), tz) : h0;
              const e = i.scheduledEnd ? hourIn(new Date(i.scheduledEnd), tz) : s + 1;
              const st = statusOf(i, day.nowH, tz);
              return (
                <span
                  key={i.id}
                  className={cx("absolute inset-y-0 rounded-full", st === "fait" && "opacity-50", st === "en_cours" && "ring-2 ring-white")}
                  style={{ left: `${pct(s)}%`, width: `${Math.max(pct(e) - pct(s), 3)}%`, background: typeColor(i.type) }}
                />
              );
            })}
          </span>
        </div>
      ))}
      <div className="grid grid-cols-[4rem_minmax(0,1fr)]">
        <span />
        <span className="relative h-5 text-[10px] text-glacier-300">
          {ticks.map((h, k) => (
            <span key={k} className={cx("absolute whitespace-nowrap pt-1", k === ticks.length - 1 ? "-translate-x-full" : k === 0 ? "" : "-translate-x-1/2")} style={{ left: `${pct(h)}%` }}>
              {h} h
            </span>
          ))}
        </span>
      </div>
      {showNow && <span aria-hidden className="pointer-events-none absolute top-0 bottom-5 w-0.5 bg-copper-500" style={{ left: `calc(4rem + (100% - 4rem) * ${pct(day.nowH) / 100})` }} />}
    </div>
  );
}

export function nextUp(day: DayData, tz: string): PlanningItem | null {
  return day.all.find((i) => statusOf(i, day.nowH, tz) === "a_venir") ?? null;
}

export function TodayPanel({ day, tz, canPlan }: { day: DayData; tz: string; canPlan: boolean }) {
  const next = nextUp(day, tz);
  const left = next?.scheduledStart ? hourIn(new Date(next.scheduledStart), tz) - day.nowH : null;
  return (
    <>
      {/* Téléphone et petite tablette : bloc de pilotage bleu nuit. */}
      <section className="rounded-2xl bg-glacier-950 p-4 text-white md:hidden" data-testid="today-mobile">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">Aujourd&apos;hui</h2>
          <Link href="/planning" className="inline-flex min-h-9 items-center gap-1 text-sm font-bold text-white/90">
            Planning <Icon name="chevron" className="size-4" />
          </Link>
        </div>
        <div className="mt-3">
          <DayCounts day={day} tz={tz} dark />
        </div>
        {day.lanes.length > 0 && <DayLanesCompact day={day} tz={tz} />}
        {next && (
          <Link href={`/interventions/${next.id}`} className="mt-2 flex items-center gap-3 rounded-xl bg-white p-3 text-ink">
            <span className="h-10 w-1 shrink-0 rounded-full" style={{ background: typeColor(next.type) }} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs text-slate-500">Prochaine · {next.technicians.map((t) => t.name.split(" ")[0]).join(", ") || "à affecter"}</span>
              <span className="block truncate text-sm font-bold">{next.title}</span>
              <span className="block truncate text-xs text-slate-500">{next.clientName}{next.siteCity ? ` · ${next.siteCity}` : ""}</span>
            </span>
            <span className="text-right">
              <span className="num block text-2xl leading-none">{formatTime(next.scheduledStart!, tz).replace(":", "h")}</span>
              {left !== null && left > 0 && <span className="text-[11px] text-slate-500">dans {hh(left)}</span>}
            </span>
          </Link>
        )}
        {canPlan && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Link href="/planning" className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white/10 text-sm font-bold">
              <Icon name="alert" className="size-4" /> {day.unscheduled.length} à placer
            </Link>
            <Link href="/interventions/nouvelle" className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white/10 text-sm font-bold">
              <Icon name="plus" className="size-4" /> Intervention
            </Link>
          </div>
        )}
      </section>

      {/* Tablette et ordinateur : bandes complètes. */}
      <Panel
        className="hidden md:flex"
        title="Aujourd'hui"
        hint={<DayCounts day={day} tz={tz} />}
        action={{ href: "/planning", label: "Ouvrir le planning" }}
      >
        <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
          {TYPE_LEGEND.map((t) => (
            <span key={t.key} className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full" style={{ background: typeColor(t.key) }} />
              {t.label}
            </span>
          ))}
          <span className="ml-auto inline-flex items-center gap-1.5">
            <span className="h-3 w-0.5 bg-copper-500" /> Maintenant
          </span>
        </div>
        {day.lanes.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">Personne au planning aujourd&apos;hui.</p>
        ) : (
          <DayLanes day={day} tz={tz} />
        )}
        {canPlan && day.unscheduled.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-surface px-3 py-2">
            <Chip tone="warn">
              <Icon name="alert" className="size-3.5" /> {day.unscheduled.length} {plural(day.unscheduled.length, "intervention")} à placer
            </Chip>
            {day.unscheduled.slice(0, 3).map((u) => (
              <Link key={u.id} href={`/interventions/${u.id}`} className="truncate rounded-md bg-white px-2 py-1 text-xs font-medium ring-1 ring-line hover:ring-brand-300">
                {interventionTypeLabel(u.type)} · {u.clientName}
                {u.siteCity ? `, ${u.siteCity}` : ""}
              </Link>
            ))}
            <Link href="/planning" className="ml-auto inline-flex items-center gap-1 text-sm font-bold text-brand-700">
              Placer dans le planning <Icon name="chevron" className="size-4" />
            </Link>
          </div>
        )}
      </Panel>
    </>
  );
}

// ─── À traiter ───────────────────────────────────────────────────────────

type Todo = { rank: number; href: string; icon: IconName; tone: Tone; title: string; sub?: string; verb: string };

export async function loadTodos(ctx: Ctx, visible: Set<TileKey>): Promise<Todo[]> {
  const todos: Todo[] = [];
  const tasks: Promise<void>[] = [];
  const has = (p: Parameters<typeof can>[1]) => can(ctx, p);
  if (has("factures.voir") || has("devis.voir")) {
    tasks.push(
      salesFor(ctx).then(({ invoices, quotes }) => {
        if (invoices?.overdueCount)
          todos.push({ rank: 0, href: "/factures?statut=en-retard", icon: "receipt", tone: "late", title: `${invoices.overdueCount} ${plural(invoices.overdueCount, "facture")} en retard`, sub: euros(invoices.overdueCents), verb: "Relancer" });
        if (quotes?.drafts.count)
          todos.push({ rank: 3, href: "/pipeline#a_valider", icon: "doc", tone: "warn", title: `${quotes.drafts.count} devis à valider`, sub: `${euros(quotes.drafts.htCents)} HT · brouillons pas encore envoyés`, verb: "Valider" });
        if (quotes?.pending.count)
          todos.push({ rank: 4, href: "/pipeline#envoye", icon: "clock", tone: "warn", title: `${quotes.pending.count} devis sans réponse`, sub: `${euros(quotes.pending.htCents)} HT en attente${quotes.expired.count ? ` · ${quotes.expired.count} expiré${quotes.expired.count > 1 ? "s" : ""}` : ""}`, verb: "Relancer" });
        if (quotes?.toInvoice.count)
          todos.push({ rank: 5, href: "/pipeline#signe", icon: "receipt", tone: "info", title: `${quotes.toInvoice.count} devis signé${quotes.toInvoice.count > 1 ? "s" : ""} à facturer`, sub: `${euros(quotes.toInvoice.htCents)} HT`, verb: "Facturer" });
      }),
    );
  }
  if (has("clients.voir") && visible.has("etancheite"))
    tasks.push(
      leakAlerts(ctx).then(({ rows, today }) => {
        const late = rows.filter((r) => r.nextLeakCheckOn && r.nextLeakCheckOn < today).length;
        if (rows.length)
          todos.push({ rank: late ? 1 : 6, href: "/parc?filtre=a-controler", icon: "drop", tone: late ? "late" : "warn", title: `${rows.length} ${plural(rows.length, "contrôle")} d'étanchéité ce mois`, sub: late ? `dont ${late} en retard` : "à planifier", verb: "Planifier" });
      }),
    );
  if (has("contrats.gerer") && visible.has("contrats"))
    tasks.push(
      listContracts(ctx).then(({ counts }) => {
        if (counts.visites) todos.push({ rank: 7, href: "/contrats?filtre=visites", icon: "calendar", tone: "warn", title: `${counts.visites} ${plural(counts.visites, "visite")} de contrat à planifier`, verb: "Planifier" });
        if (counts.factures) todos.push({ rank: 8, href: "/contrats?filtre=a-facturer", icon: "receipt", tone: "info", title: `${counts.factures} ${plural(counts.factures, "facture")} de contrat à préparer`, verb: "Préparer" });
      }),
    );
  if (has("stock.gerer") && visible.has("stock"))
    tasks.push(
      stockOverview(ctx).then((items) => {
        const low = items.filter((i) => i.alert);
        if (low.length) todos.push({ rank: 9, href: "/stock", icon: "box", tone: "warn", title: `${low.length} ${plural(low.length, "article")} sous le stock minimum`, sub: low.slice(0, 2).map((i) => i.name).join(", "), verb: "Commander" });
      }),
    );
  if (has("relances.envoyer") && visible.has("relances"))
    tasks.push(
      listOpportunities(ctx).then(({ items }) => {
        if (items.length) todos.push({ rank: 10, href: "/relances", icon: "whatsapp", tone: "info", title: `${items.length} ${plural(items.length, "client")} à relancer`, sub: "Entretiens, devis, impayés, contrats", verb: "Relancer" });
      }),
    );
  tasks.push(
    Promise.all([complianceAlerts(ctx).catch(() => []), pendingLeaveCount(ctx).catch(() => 0), bookingConflictList(ctx).catch(() => [])]).then(([docs, leaves, conflicts]) => {
      if (conflicts.length) todos.push({ rank: 1, href: "/planning?vue=ressources", icon: "tool", tone: "late", title: `${conflicts.length} matériel en conflit de dates`, sub: conflicts[0].assetName, verb: "Arbitrer" });
      const expired = docs.filter((d) => d.status === "expire");
      if (docs.length)
        todos.push({ rank: expired.length ? 2 : 11, href: "/documents", icon: "shield", tone: expired.length ? "late" : "warn", title: expired.length ? `${expired.length} ${plural(expired.length, "pièce")} ${plural(expired.length, "expirée")}` : `${docs.length} ${plural(docs.length, "pièce")} à renouveler`, sub: docs[0] ? `${docs[0].label} · ${docs[0].ownerLabel}` : undefined, verb: "Demander" });
      if (leaves) todos.push({ rank: 6, href: "/equipe", icon: "sun", tone: "warn", title: `${leaves} ${plural(leaves, "demande")} de congé`, verb: "Répondre" });
    }),
  );
  await Promise.all(tasks.map((t) => t.catch(() => undefined)));
  return todos.sort((a, b) => a.rank - b.rank);
}

export async function TodoPanel({ ctx, tz, visible, limit = 8 }: { ctx: Ctx; tz: string; visible: Set<TileKey>; limit?: number }) {
  const [todos, done] = await Promise.all([loadTodos(ctx, visible), doneToday(ctx, tz).catch(() => [])]);
  const shown = todos.slice(0, limit);
  const mobileShown = todos.slice(0, 4);
  return (
    <Panel title="À traiter" count={todos.length} hint={<span className="hidden sm:inline">du plus urgent au moins urgent</span>} className="h-full" flush>
      <div data-testid="todo">
        {todos.length === 0 ? (
          <p className="flex items-center gap-2 px-5 py-6 text-sm text-slate-600">
            <Icon name="check" className="size-5 text-ok" /> Rien d&apos;urgent : tout est à jour.
          </p>
        ) : (
          <>
            <ul className="divide-y divide-line px-2 md:hidden">
              {mobileShown.map((t) => (
                <li key={t.title}>
                  <ActionItem {...t} />
                </li>
              ))}
            </ul>
            <ul className="hidden divide-y divide-line px-2 md:block">
              {shown.map((t) => (
                <li key={t.title}>
                  <ActionItem {...t} />
                </li>
              ))}
            </ul>
            {todos.length > 4 && (
              <details className="group md:hidden">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 px-4 text-sm font-bold text-brand-700 [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">Voir les {todos.length - 4} autres</span>
                  <span className="hidden group-open:inline">Masquer</span>
                  <Icon name="down" className="size-4 group-open:rotate-180" />
                </summary>
                <ul className="divide-y divide-line px-2">
                  {todos.slice(4).map((t) => (
                    <li key={t.title}>
                      <ActionItem {...t} />
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
        {done.length > 0 && (
          <div className="mx-3 mt-3 rounded-xl bg-surface px-3 py-2.5" data-testid="done-today">
            <p className="text-xs font-bold text-slate-600">Déjà traité aujourd&apos;hui</p>
            <ul className="mt-1 space-y-1">
              {done.map((d) => (
                <li key={d.at + d.label} className="flex items-center gap-2 text-[13px] text-slate-600">
                  <Icon name="check" className="size-3.5 shrink-0 text-ok" />
                  <span className="min-w-0 flex-1 truncate">{d.label}</span>
                  <span className="shrink-0 tabular-nums text-slate-400">{formatTime(d.at, tz).replace(":", " h ")}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  );
}

// ─── L'argent ────────────────────────────────────────────────────────────

function Cell({ href, label, icon, children, sub, className }: { href: string; label: string; icon: IconName; children: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <Link href={href} className={cx("block min-w-0 border-line p-3 hover:bg-slate-50 sm:p-4 lg:px-5", className)}>
      <span className="flex items-center gap-1.5 text-[13px] text-slate-500">
        <Icon name={icon} className="size-3.5" /> {label}
      </span>
      <span className="num mt-1 block truncate text-[26px] leading-none sm:text-[30px] 2xl:text-[36px]">{children}</span>
      {sub && <span className="mt-1.5 block text-xs text-slate-600 sm:text-[13px]">{sub}</span>}
    </Link>
  );
}

const big = (cents: number) => Math.round(cents / 100).toLocaleString("fr-FR");

export async function MoneyBand({ ctx, order }: { ctx: Ctx; order: TileKey[] }) {
  const want = order.filter((k) => ["ca", "encaisse", "a_encaisser", "tresorerie"].includes(k));
  if (!want.length) return null;
  const [{ invoices, today }, t] = await Promise.all([salesFor(ctx), want.includes("tresorerie") ? treasuryFor(ctx) : Promise.resolve(null)]);
  const cells: ReactNode[] = [];
  for (const k of want) {
    if (k === "ca" && invoices) {
      const ly = invoices.lastYearMonthHtCents;
      const delta = ly > 0 ? Math.round(((invoices.monthHtCents - ly) / ly) * 100) : null;
      cells.push(
        <Cell key={k} href="/factures" label={`Facturé en ${MONTHS[Number(today.slice(5, 7)) - 1].replace(".", "")}`} icon="receipt" sub={<>{delta !== null && <b className={delta >= 0 ? "text-ok" : "text-late"}>{delta >= 0 ? "↑" : "↓"} {Math.abs(delta)} %</b>} {delta !== null ? `vs ${monthLabel(today.slice(0, 7))} ${Number(today.slice(0, 4)) - 1} · ` : ""}{euros(invoices.yearHtCents)} depuis janvier</>}>
          {big(invoices.monthHtCents)} <span className="text-base font-semibold text-slate-500">€ HT</span>
        </Cell>,
      );
    }
    if (k === "encaisse" && invoices)
      cells.push(
        <Cell key={k} href="/factures?statut=payees" label="Encaissé ce mois" icon="wallet" sub="Règlements clients enregistrés (TTC)">
          {big(invoices.collectedMonthCents)} <span className="text-base font-semibold text-slate-500">€</span>
        </Cell>,
      );
    if (k === "a_encaisser" && invoices) {
      const part = invoices.receivableCents ? (invoices.overdueCents / invoices.receivableCents) * 100 : 0;
      cells.push(
        <Cell
          key={k}
          href={invoices.overdueCount ? "/factures?statut=en-retard" : "/factures?statut=a-encaisser"}
          label="Reste à encaisser"
          icon="clock"
          sub={
            <>
              <span className="mb-1.5 flex h-1.5 overflow-hidden rounded-full bg-brand-100" aria-hidden>
                <span className="h-full bg-late" style={{ width: `${part}%` }} />
              </span>
              {invoices.overdueCount ? <b className="text-late">{euros(invoices.overdueCents)} en retard</b> : <b className="text-ok">Rien en retard</b>} · {euros(invoices.receivableCents - invoices.overdueCents)} pas encore échus
            </>
          }
        >
          {big(invoices.receivableCents)} <span className="text-base font-semibold text-slate-500">€</span>
        </Cell>,
      );
    }
    if (k === "tresorerie" && t) {
      if (t.balance === null) {
        cells.push(
          <Cell key={k} href="/tresorerie" label="Trésorerie" icon="chart" sub="Saisissez votre solde bancaire pour voir 13 semaines">
            —
          </Cell>,
        );
      } else {
        const series = [t.estimatedTodayCents, ...t.weeks.map((w) => w.balanceCents)];
        const max = Math.max(...series, 1);
        const min = Math.min(...series, 0);
        const pts = series.map((v, i) => `${(i / (series.length - 1)) * 100},${30 - ((v - min) / (max - min || 1)) * 28}`).join(" ");
        cells.push(
          <Cell
            key={k}
            href="/tresorerie"
            label="Trésorerie"
            icon="chart"
            sub={
              <>
                <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="mb-1 block h-7 w-full" aria-hidden>
                  <polyline points={pts} fill="none" stroke="var(--color-brand-600)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
                </svg>
                Point bas prévu : <b className={t.lowest.cents < 0 ? "text-late" : "text-warn"}>{euros(t.lowest.cents)}</b> le {formatIsoDate(t.lowest.on, "medium")}
              </>
            }
          >
            {big(t.estimatedTodayCents)} <span className="text-base font-semibold text-slate-500">€</span>
          </Cell>,
        );
      }
    }
  }
  if (!cells.length) return null;
  return (
    <section
      className="glass grid grid-cols-2 overflow-hidden rounded-2xl bg-white ring-1 ring-line [&>*]:[border-right-width:1px] [&>*]:[border-bottom-width:1px] md:[grid-template-columns:repeat(var(--n),minmax(0,1fr))] md:[&>*]:[border-bottom-width:0]"
      style={{ "--n": cells.length } as CSSProperties}
      aria-label="L'argent"
    >
      {cells}
    </section>
  );
}

/** Facturé HT mois par mois, barres de l'année et courbe pointillée de l'an dernier. */
export async function YearChart({ ctx }: { ctx: Ctx }) {
  const { invoices } = await salesFor(ctx);
  if (!invoices) return null;
  const vals = invoices.months.map((m) => m.htCents);
  const prev = invoices.monthsPrev.map((m) => m.htCents);
  const top = Math.max(...vals, ...prev, 1);
  const step = [100000, 250000, 500000, 1000000, 2500000, 5000000, 10000000].find((s) => top / s <= 5) ?? 25000000;
  const max = Math.ceil(top / step) * step;
  const ticks = Array.from({ length: max / step + 1 }, (_, k) => k * step);
  const hasPrev = prev.some((v) => v > 0);
  const k = (c: number) => (c >= 100000 ? `${Math.round(c / 100000)} k€` : `${Math.round(c / 100)} €`);
  return (
    <Panel title="Facturé HT, mois par mois" hint={<span className="flex items-center gap-3 text-xs"><span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm bg-brand-500/70" />{invoices.months[11].month.slice(0, 4)}</span>{hasPrev && <span className="inline-flex items-center gap-1"><span className="w-4 border-t-2 border-dashed border-slate-500" />{invoices.monthsPrev[11].month.slice(0, 4)}</span>}</span>} className="h-full">
      <div className="mt-3 grid grid-cols-[2.75rem_minmax(0,1fr)]" role="img" aria-label="Chiffre d'affaires HT des 12 derniers mois">
        <div className="relative h-44 text-[11px] text-slate-500 2xl:h-48">
          {ticks.map((t) => (
            <span key={t} className="absolute right-2 -translate-y-1/2 tabular-nums" style={{ bottom: `${(t / max) * 100}%` }}>
              {k(t)}
            </span>
          ))}
        </div>
        <div className="relative h-44 border-b border-slate-300 2xl:h-48">
          {ticks.slice(1).map((t) => (
            <span key={t} aria-hidden className="absolute inset-x-0 border-t border-slate-100" style={{ bottom: `${(t / max) * 100}%` }} />
          ))}
          <div className="absolute inset-0 grid grid-cols-12">
            {vals.map((v, i) => (
              <div key={i} className="relative flex items-end justify-center" title={`${monthLabel(invoices.months[i].month)} : ${euros(v)} HT`}>
                {i === 11 && <span className="num absolute -translate-y-full whitespace-nowrap text-sm" style={{ bottom: `${(v / max) * 100}%` }}>{(v / 100000).toFixed(1).replace(".", ",")} k€</span>}
                <span className={cx("anim-bar w-[46%] max-w-12 rounded-t-[4px]", i === 11 ? "bg-brand-600" : "bg-brand-500/45")} style={{ height: `${(v / max) * 100}%` }} />
              </div>
            ))}
          </div>
          {hasPrev && (
            <svg viewBox="0 0 120 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
              <polyline points={prev.map((v, i) => `${i * 10 + 5},${100 - (v / max) * 100}`).join(" ")} fill="none" stroke="#475569" strokeWidth="1.5" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />
            </svg>
          )}
        </div>
        <span />
        <div className="grid grid-cols-12 pt-1 text-center text-[10px] text-slate-500 max-sm:[&>span:nth-child(even)]:invisible sm:text-[11px]">
          {invoices.months.map((m, i) => (
            <span key={m.month} className={cx(i === 11 && "font-bold text-ink")}>
              {monthLabel(m.month)}
            </span>
          ))}
        </div>
      </div>
    </Panel>
  );
}

export async function QuotesPanel({ ctx, order }: { ctx: Ctx; order: TileKey[] }) {
  const { quotes } = await salesFor(ctx);
  if (!quotes) return null;
  const stages = [
    { key: "devis_a_valider" as TileKey, n: quotes.drafts, label: "À valider", sub: "Brouillons pas encore envoyés", href: "/pipeline#a_valider" },
    { key: "devis_en_attente" as TileKey, n: quotes.pending, label: "Envoyés, sans réponse", sub: quotes.expired.count ? `+ ${quotes.expired.count} expiré${quotes.expired.count > 1 ? "s" : ""}` : "En attente du client", href: "/pipeline#envoye" },
    { key: "devis_a_facturer" as TileKey, n: quotes.toInvoice, label: "Signés, à facturer", sub: "Facture finale pas encore émise", href: "/pipeline#signe" },
  ].filter((s) => order.includes(s.key));
  const rate = quotes.issued90 ? Math.round((quotes.signed90 / quotes.issued90) * 100) : null;
  return (
    <Panel title="Devis en cours" action={{ href: "/pipeline", label: "Pipeline" }} className="h-full">
      <ol className="space-y-2">
        {stages.map((s, i) => (
          <li key={s.key}>
            <Link href={s.href} className="flex items-center gap-3 rounded-xl bg-surface px-3 py-2.5 hover:bg-slate-100">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-white text-xs font-bold text-slate-600 ring-1 ring-line">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold">{s.label}</span>
                <span className="block truncate text-xs text-slate-500">{s.sub}</span>
              </span>
              <span className="text-right">
                <span className="num block text-2xl leading-none">{s.n.count}</span>
                <span className="text-[11px] tabular-nums text-slate-500">{euros(s.n.htCents)} HT</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
      {order.includes("signature") && (
        <div className="mt-3 flex items-end gap-4">
          <span>
            <span className="num block text-[32px] leading-none">{rate === null ? "—" : `${rate} %`}</span>
            <span className="text-xs text-slate-500">signés sur 90 jours</span>
          </span>
          <span className="min-w-0 flex-1 pb-1">
            <span className="block h-2 overflow-hidden rounded-full bg-slate-200">
              <span className="anim-width block h-full rounded-full bg-brand-600" style={{ width: `${rate ?? 0}%` }} />
            </span>
            <span className="mt-1 block text-xs text-slate-500">
              {quotes.signed90} devis signés sur {quotes.issued90}
            </span>
          </span>
        </div>
      )}
    </Panel>
  );
}

// ─── Bas de page : chantiers, parc et contrats, équipe ───────────────────

export async function JobsPanel({ ctx }: { ctx: Ctx }) {
  const rows = await listJobs(ctx, { filter: "en-cours" });
  return (
    <Panel title="Chantiers en cours" hint="marge prévue, réalisée" action={{ href: "/chantiers", label: "Tous" }}>
      {rows.length === 0 ? (
        <p className="py-2 text-sm text-slate-500">Aucun chantier en cours.</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.slice(0, 4).map((r) => {
            const rate = r.result.marginRateX1000 === null ? null : Math.round(r.result.marginRateX1000 / 10);
            const plan = r.result.plannedMarginRateX1000 === null ? null : Math.round(r.result.plannedMarginRateX1000 / 10);
            const low = rate !== null && plan !== null && rate < plan - 5;
            return (
              <li key={r.id}>
                <Link href={`/chantiers/${r.id}`} className="grid grid-cols-[minmax(0,1fr)_auto_5rem_3.5rem] items-center gap-3 py-2 hover:bg-slate-50">
                  <span className="min-w-0 truncate text-sm">
                    <b>{r.clientName}</b> <span className="text-slate-500">· {r.subject ?? r.number}</span>
                  </span>
                  <span className="hidden text-xs tabular-nums text-slate-500 sm:block">{euros(r.result.soldHtCents)} vendus</span>
                  <span className="relative h-1.5 rounded-full bg-slate-200" aria-hidden>
                    <span className={cx("absolute inset-y-0 left-0 rounded-full", low ? "bg-warn-fill" : "bg-brand-600")} style={{ width: `${Math.max(0, Math.min(100, rate ?? 0))}%` }} />
                    {plan !== null && <span className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: `${Math.max(0, Math.min(100, plan))}%` }} />}
                  </span>
                  <span className={cx("num text-right text-lg", low ? "text-warn" : "text-ink")}>{rate === null ? "—" : `${rate} %`}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function Line({ href, icon, label, value, chip }: { href: string; icon: IconName; label: string; value: ReactNode; chip?: ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex min-h-10 items-center gap-2.5 py-1.5 text-sm hover:bg-slate-50">
        <Icon name={icon} className="size-4 shrink-0 text-slate-500" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {chip}
        <span className="num text-xl leading-none">{value}</span>
      </Link>
    </li>
  );
}

export async function ParcPanel({ ctx, order }: { ctx: Ctx; order: TileKey[] }) {
  const [leaks, contracts] = await Promise.all([
    order.includes("etancheite") && can(ctx, "clients.voir") ? leakAlerts(ctx) : null,
    order.includes("contrats") && can(ctx, "contrats.gerer") ? listContracts(ctx) : null,
  ]);
  if (!leaks && !contracts) return null;
  const late = leaks ? leaks.rows.filter((r) => r.nextLeakCheckOn && r.nextLeakCheckOn < leaks.today).length : 0;
  return (
    <Panel title="Parc et contrats" action={{ href: "/parc", label: "Parc" }}>
      <ul className="divide-y divide-line">
        {leaks && <Line href="/parc?filtre=a-controler" icon="drop" label="Contrôles d'étanchéité ce mois" value={leaks.rows.length} chip={late ? <Chip tone="late">{late} en retard</Chip> : undefined} />}
        {contracts && <Line href="/contrats?filtre=visites" icon="calendar" label="Visites de contrat à planifier" value={contracts.counts.visites} />}
        {contracts && <Line href="/contrats?filtre=a-facturer" icon="receipt" label="Factures de contrat à préparer" value={contracts.counts.factures} />}
      </ul>
    </Panel>
  );
}

export async function TeamPanel({ ctx, day }: { ctx: Ctx; day: DayData }) {
  const today = day.today;
  const [leaves, docs] = await Promise.all([
    listLeaves(ctx, { from: today, to: addDays(today, 14), status: ["acceptee"] }).catch(() => []),
    complianceAlerts(ctx).catch(() => []),
  ]);
  const expired = docs.filter((d) => d.status === "expire").length;
  return (
    <Panel title="Équipe cette semaine" action={{ href: "/planning", label: "Planning" }}>
      <ul className="divide-y divide-line">
        {day.weekLoadPct !== null && <Line href="/planning" icon="users" label="Charge planifiée de l'équipe" value={`${day.weekLoadPct} %`} />}
        {leaves.slice(0, 2).map((l) => (
          <li key={l.id}>
            <Link href="/equipe" className="flex min-h-10 items-center gap-2.5 py-1.5 text-sm hover:bg-slate-50">
              <Icon name="sun" className="size-4 shrink-0 text-slate-500" />
              <span className="min-w-0 flex-1 truncate">{l.userName} en congé</span>
              <span className="text-xs text-slate-500">
                du {formatIsoDate(l.startOn, "medium")} au {formatIsoDate(l.endOn, "medium")}
              </span>
            </Link>
          </li>
        ))}
        <Line href="/documents" icon="shield" label="Pièces d'équipe à renouveler" value={docs.length} chip={expired ? <Chip tone="late">{expired} expirée{expired > 1 ? "s" : ""}</Chip> : undefined} />
      </ul>
    </Panel>
  );
}

export function PanelSkeleton({ title, rows = 3, className }: { title: string; rows?: number; className?: string }) {
  return (
    <section className={cx("glass rounded-2xl bg-white p-4 ring-1 ring-line lg:p-5", className)} aria-busy="true">
      <p className="text-[15px] font-bold">{title}</p>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="mt-3 h-8 animate-pulse rounded-lg bg-slate-100" />
      ))}
    </section>
  );
}
