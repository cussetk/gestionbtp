import type { Metadata } from "next";
import Link from "@/components/link";
import { requireActiveSession, toCtx } from "@/lib/session";
import { can, ForbiddenError } from "@/lib/permissions";
import { addDays, formatDayLong, formatDayShort, formatTime, localDate, weekStart, zonedToUtc } from "@/lib/dates";
import { interventionTypeLabel } from "@/lib/fluids";
import { listInterventions, type PlanningItem } from "@/server/interventions";
import { teamOptions } from "@/server/members";
import { Chip, Fab, Icon, PageHeader, Panel, cx } from "@/components/ui";
import { TodayPanel, hourIn, loadDay, typeColor } from "@/components/dashboard/cockpit";
import { InterventionStatusBadge } from "@/components/terrain/badges";
import { ResourcesView, rangeDays } from "@/components/planning/resources-view";
import { absencesBetween, teamMembers } from "@/server/hr";
import { listAssets, listBookings } from "@/server/assets";

export const metadata: Metadata = { title: "Planning" };

/** Statut lisible d'une intervention : vert = fait, orange = en cours, rouge = en retard (toujours avec le mot). */
function stateOf(i: PlanningItem, today: string, nowH: number, tz: string): { tone: "ok" | "warn" | "late"; label: string } | null {
  if (i.status === "terminee") return { tone: "ok", label: "Fait" };
  if (i.status === "en_cours") return { tone: "warn", label: "En cours" };
  if (i.status === "planifiee" && i.scheduledStart) {
    const d = localDate(tz, new Date(i.scheduledStart));
    if (d < today || (d === today && hourIn(new Date(i.scheduledStart), tz) + 0.25 < nowH)) return { tone: "late", label: "En retard" };
  }
  return null;
}

export default async function PlanningPage({ searchParams }: PageProps<"/planning">) {
  const session = await requireActiveSession();
  const office = can(session, "planning.tous");
  if (!office && !can(session, "interventions.realiser")) throw new ForbiddenError("interventions.realiser");
  const ctx = toCtx(session);
  const tz = session.orgTimezone;
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const today = localDate(tz);
  const monday = weekStart(/^\d{4}-\d{2}-\d{2}$/.test(one(sp.semaine)) ? one(sp.semaine) : today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const resources = office && one(sp.vue) === "ressources";
  const viewSwitch = office && (
    <nav aria-label="Vue" className="flex rounded-xl bg-white p-1 ring-1 ring-line">
      {[
        ["semaine", "Semaine", "calendar"],
        ["ressources", "Ressources", "timeline"],
      ].map(([k, l, icon]) => (
        <Link
          key={k}
          href={`/planning?semaine=${monday}${k === "ressources" ? "&vue=ressources" : ""}`}
          aria-current={(k === "ressources") === resources ? "page" : undefined}
          className={cx("flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-bold", (k === "ressources") === resources ? "bg-glacier-950 text-white" : "text-slate-600 hover:bg-slate-50")}
        >
          <Icon name={icon as "calendar"} className="size-4" /> {l}
        </Link>
      ))}
    </nav>
  );

  if (resources) {
    const span = rangeDays(monday, 14);
    const from = span[0];
    const to = span[span.length - 1];
    const [members, items, leaves, assetList, bookings] = await Promise.all([
      teamMembers(session.orgId),
      listInterventions(ctx, { from: zonedToUtc(`${from}T00:00`, tz), to: zonedToUtc(`${addDays(to, 1)}T00:00`, tz) }),
      absencesBetween(ctx, from, to),
      listAssets(ctx),
      listBookings(ctx, { from, to }),
    ]);
    const qs = (w: string) => `/planning?semaine=${w}&vue=ressources`;
    return (
      <>
        <PageHeader title="Planning" subtitle="Qui et quel matériel est où, sur deux semaines" />
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {viewSwitch}
          <div className="flex items-center rounded-xl bg-white ring-1 ring-line">
            <Link href={qs(addDays(monday, -14))} aria-label="Deux semaines plus tôt" className="grid size-11 place-items-center text-brand-700">
              <Icon name="back" />
            </Link>
            <span className="min-w-40 px-1 text-center text-sm font-bold">
              {formatDayShort(from)} au {formatDayShort(to)}
            </span>
            <Link href={qs(addDays(monday, 14))} aria-label="Deux semaines plus tard" className="grid size-11 place-items-center text-brand-700">
              <Icon name="chevron" />
            </Link>
          </div>
          {monday !== weekStart(today) && (
            <Link href={qs(today)} className="flex h-11 items-center rounded-xl px-3 text-sm font-bold text-brand-700 ring-1 ring-brand-200">
              Aujourd&apos;hui
            </Link>
          )}
          {can(session, "materiel.gerer") && (
            <Link href="/materiel" className="ml-auto flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-brand-700 ring-1 ring-brand-200">
              <Icon name="tool" className="size-4" /> Matériel
            </Link>
          )}
        </div>
        <ResourcesView
          days={span}
          today={today}
          tz={tz}
          members={members.filter((m) => m.active)}
          interventions={items}
          leaves={leaves}
          assets={assetList.assets}
          bookings={bookings}
          canBook={can(session, "materiel.gerer")}
        />
      </>
    );
  }
  const team = office ? await teamOptions(session.orgId) : [];
  const techParam = one(sp.tech);
  const tech = office ? (team.some((t) => t.id === techParam) ? techParam : undefined) : session.userId;
  const thisWeek = monday === weekStart(today);
  const [week, unscheduled, day] = await Promise.all([
    listInterventions(ctx, { from: zonedToUtc(`${monday}T00:00`, tz), to: zonedToUtc(`${addDays(monday, 7)}T00:00`, tz), technicianId: tech }),
    listInterventions(ctx, { unscheduled: true, technicianId: tech, status: ["planifiee", "en_cours"] }),
    thisWeek && office && !tech ? loadDay(ctx, tz) : Promise.resolve(null),
  ]);
  const nowH = hourIn(new Date(), tz);
  const byDay = new Map<string, PlanningItem[]>(days.map((d) => [d, []]));
  for (const i of week) {
    const d = localDate(tz, i.scheduledStart!);
    byDay.get(d)?.push(i);
  }
  const q = (params: Record<string, string | undefined>) => {
    const u = new URLSearchParams(Object.entries({ semaine: monday, tech: techParam || undefined, ...params }).filter(([, v]) => v) as [string, string][]);
    return `/planning?${u}`;
  };
  const weekLabel = `${formatDayShort(days[0])} au ${formatDayShort(days[6])}`;
  const live = week.filter((i) => i.status !== "annulee");
  // Semaine affichée sur 6 jours si le dimanche est vide (plus de place pour le reste).
  const shownDays = (byDay.get(days[6]) ?? []).length ? days : days.slice(0, 6);
  const matrix = office && !tech;
  const rows = matrix
    ? [...team.map((t) => ({ id: t.id, name: t.name })), ...(live.some((i) => i.technicians.length === 0) ? [{ id: "", name: "Non attribuées" }] : [])]
    : [];
  const todayItems = (byDay.get(today) ?? []).filter((i) => i.status !== "annulee");
  const current = todayItems.find((i) => i.status === "en_cours") ?? todayItems.find((i) => i.status === "planifiee") ?? null;

  const toolbar = (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      {viewSwitch}
      <div className="flex items-center rounded-xl bg-white ring-1 ring-line">
        <Link href={q({ semaine: addDays(monday, -7) })} aria-label="Semaine précédente" className="grid size-11 place-items-center text-brand-700">
          <Icon name="back" />
        </Link>
        <span className="min-w-36 px-1 text-center text-sm font-bold">{weekLabel}</span>
        <Link href={q({ semaine: addDays(monday, 7) })} aria-label="Semaine suivante" className="grid size-11 place-items-center text-brand-700">
          <Icon name="chevron" />
        </Link>
      </div>
      {!thisWeek && (
        <Link href={q({ semaine: today })} className="flex h-11 items-center rounded-xl bg-white px-3 text-sm font-bold text-brand-700 ring-1 ring-line">
          Aujourd&apos;hui
        </Link>
      )}
      {office && team.length > 1 && (
        <nav aria-label="Technicien" className="-mx-3 flex w-full gap-2 overflow-x-auto px-3 pb-1 lg:mx-0 lg:w-auto lg:px-0">
          <Link href={q({ tech: undefined })} aria-current={!tech ? "page" : undefined} className={cx("flex h-10 shrink-0 items-center rounded-lg px-3.5 text-sm font-bold", !tech ? "bg-glacier-950 text-white" : "bg-white text-slate-600 ring-1 ring-line")}>
            Toute l&apos;équipe
          </Link>
          {team.map((t) => (
            <Link key={t.id} href={q({ tech: t.id })} aria-current={tech === t.id ? "page" : undefined} className={cx("flex h-10 shrink-0 items-center rounded-lg px-3.5 text-sm font-bold", tech === t.id ? "bg-glacier-950 text-white" : "bg-white text-slate-600 ring-1 ring-line")}>
              {t.name}
            </Link>
          ))}
        </nav>
      )}
      <span className="ml-auto hidden items-center gap-3 text-xs text-slate-600 xl:flex">
        {[
          ["entretien", "Entretien"],
          ["depannage", "Dépannage"],
          ["installation", "Installation"],
          ["controle_etancheite", "Contrôle d'étanchéité"],
        ].map(([k, l]) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full" style={{ background: typeColor(k) }} />
            {l}
          </span>
        ))}
      </span>
    </div>
  );

  const dayColumns = (
    <div className={cx("grid grid-cols-1 gap-3 lg:gap-2", shownDays.length === 7 ? "lg:grid-cols-7" : "lg:grid-cols-6")}>
      {shownDays.map((d) => {
        const items = byDay.get(d) ?? [];
        const isToday = d === today;
        return (
          <section key={d} aria-label={formatDayLong(d)} className={cx("rounded-2xl p-2 lg:min-h-64", isToday ? "bg-brand-50 ring-2 ring-brand-300" : "bg-white ring-1 ring-line", items.length === 0 && !isToday && "max-lg:py-1")}>
            <header className="flex items-center justify-between px-1 pb-1">
              <h2 className={cx("text-sm font-bold capitalize", isToday ? "text-brand-800" : "text-slate-600")}>
                <span className="lg:hidden">{formatDayLong(d)}</span>
                <span className="hidden lg:inline">{formatDayShort(d)}</span>
                {items.length > 0 && <span className="ml-1.5 font-normal text-slate-500">· {items.length}</span>}
              </h2>
              <Link href={`/interventions/nouvelle?date=${d}`} aria-label={`Ajouter une intervention le ${formatDayLong(d)}`} className="grid size-9 place-items-center rounded-full text-brand-700 hover:bg-white">
                <Icon name="plus" className="size-4" />
              </Link>
            </header>
            {items.length === 0 ? (
              <p className="px-1 pb-1 text-xs text-slate-400">Libre</p>
            ) : (
              <ul className="space-y-1.5">
                {items.map((i) => (
                  <li key={i.id}>
                    <PlanningCard i={i} tz={tz} showTech={office && !tech} state={stateOf(i, today, nowH, tz)} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );

  // Équipe × jours : une bande par personne, comme au tableau de bord (ordinateur et tablette paysage).
  const teamMatrix = matrix && (
    <div className="glass hidden overflow-hidden rounded-2xl bg-white ring-1 ring-line lg:block" data-testid="planning-matrix">
      <div className="grid border-b border-line bg-surface/60" style={{ gridTemplateColumns: `11rem repeat(${shownDays.length}, minmax(0, 1fr))` }}>
        <span />
        {shownDays.map((d) => {
          const n = (byDay.get(d) ?? []).filter((i) => i.status !== "annulee").length;
          return (
            <div key={d} className={cx("border-l border-line px-2 py-2 text-center text-sm font-bold", d === today ? "bg-glacier-950 text-white" : "text-slate-700")}>
              <span className="capitalize">{formatDayShort(d)}</span>
              <span className={cx("block text-xs font-normal", d === today ? "text-glacier-300" : "text-slate-500")}>
                {n} intervention{n > 1 ? "s" : ""}
              </span>
            </div>
          );
        })}
      </div>
      {rows.map((r) => (
        <div key={r.id || "none"} className="grid border-b border-line last:border-b-0" style={{ gridTemplateColumns: `11rem repeat(${shownDays.length}, minmax(0, 1fr))` }}>
          <div className="flex items-start gap-2 px-3 py-3">
            <span className={cx("grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold", r.id ? "bg-brand-50 text-brand-700" : "tone-warn")}>
              {r.id ? r.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() : <Icon name="alert" className="size-4" />}
            </span>
            <span className="min-w-0 text-sm font-bold leading-tight">{r.name}</span>
          </div>
          {shownDays.map((d) => {
            const items = (byDay.get(d) ?? []).filter((i) => (r.id ? i.technicians.some((t) => t.id === r.id) : i.technicians.length === 0));
            return (
              <div key={d} className={cx("min-h-24 space-y-1 border-l border-line p-1.5", d === today && "bg-brand-50/50", items.length === 0 && "bg-[repeating-linear-gradient(135deg,transparent_0_8px,rgb(226_232_240/0.5)_8px_9px)]")}>
                {items.map((i) => (
                  <MiniCard key={i.id} i={i} tz={tz} state={stateOf(i, today, nowH, tz)} />
                ))}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );

  const toPlace = (
    <Panel title="À placer" count={unscheduled.length} flush>
      {unscheduled.length === 0 ? (
        <p className="flex items-center gap-2 px-4 pb-3 pt-1 text-sm text-slate-600 lg:px-5">
          <Icon name="check" className="size-4 text-ok" /> Tout est planifié.
        </p>
      ) : (
        <ul className="space-y-1.5 px-3 pb-2">
          {unscheduled.map((i) => (
            <li key={i.id}>
              <PlanningCard i={i} tz={tz} showTech={office} state={null} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );

  return (
    <>
      <PageHeader title={office ? "Planning" : thisWeek ? "Ta journée" : "Ton planning"} subtitle={office ? `Semaine du ${formatDayShort(monday)} · ${live.length} intervention${live.length > 1 ? "s" : ""}${day?.weekLoadPct != null ? ` · équipe chargée à ${day.weekLoadPct} %` : ""}` : `${formatDayLong(today)} · ${todayItems.length} intervention${todayItems.length > 1 ? "s" : ""}`} primary={{ href: "/interventions/nouvelle", label: "Nouvelle intervention" }} />
      {!office && thisWeek && (
        <div className="mb-5 grid items-start gap-4 lg:grid-cols-[minmax(0,30rem)_minmax(0,1fr)] 2xl:grid-cols-[minmax(0,36rem)_minmax(0,1fr)]">
          <TechNow i={current} tz={tz} />
          <Panel title="Planning du jour" action={{ href: `/planning?semaine=${monday}`, label: "Semaine" }} flush>
            {todayItems.length === 0 ? (
              <p className="px-5 pb-4 text-sm text-slate-500">Rien de prévu aujourd&apos;hui.</p>
            ) : (
              <ul className="divide-y divide-line px-2 pb-1">
                {todayItems.map((i) => {
                  const st = stateOf(i, today, nowH, tz);
                  return (
                    <li key={i.id}>
                      <Link href={`/interventions/${i.id}`} className={cx("flex min-h-16 items-center gap-3 rounded-lg px-2 py-2 hover:bg-slate-50", i.id === current?.id && "bg-surface", st?.tone === "ok" && "opacity-60")}>
                        <span className="num w-14 shrink-0 text-lg">{formatTime(i.scheduledStart!, tz).replace(":", "h")}</span>
                        <span className="size-2.5 shrink-0 rounded-full" style={{ background: typeColor(i.type) }} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-bold">{i.title}</span>
                          <span className="block truncate text-sm text-slate-500">
                            {i.clientName}
                            {i.siteCity ? ` · ${i.siteCity}` : ""}
                          </span>
                        </span>
                        {st && <Chip tone={st.tone}>{st.label}</Chip>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
      )}
      {office && day && !tech && (
        <div className="mb-4">
          <TodayPanel day={day} tz={tz} canPlan />
        </div>
      )}
      {toolbar}
      {office ? (
        <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_24rem]">
          <div className="min-w-0">
            {teamMatrix}
            <div className={cx(matrix && "lg:hidden")}>{dayColumns}</div>
          </div>
          <aside className="min-w-0 2xl:sticky 2xl:top-24">{toPlace}</aside>
        </div>
      ) : (
        <>
          {dayColumns}
          {unscheduled.length > 0 && <div className="mt-4">{toPlace}</div>}
        </>
      )}
      <Fab href="/interventions/nouvelle" label="Intervention" />
    </>
  );
}

/** Technicien : l'intervention du moment en tête, trois gros boutons utilisables avec des gants. */
function TechNow({ i, tz }: { i: PlanningItem | null; tz: string }) {
  if (!i) {
    return (
      <section className="rounded-2xl bg-glacier-950 p-5 text-white">
        <p className="font-bold">Rien en cours</p>
        <p className="mt-1 text-sm text-glacier-300">Aucune autre intervention prévue aujourd&apos;hui.</p>
      </section>
    );
  }
  const dest = i.latitude != null && i.longitude != null ? `${i.latitude},${i.longitude}` : i.siteAddress;
  const big = "flex min-h-14 items-center justify-center gap-1.5 rounded-xl text-[15px] font-bold max-[379px]:flex-col max-[379px]:gap-0.5 max-[379px]:text-sm sm:gap-2 sm:text-base";
  return (
    <section className="rounded-2xl bg-glacier-950 p-4 text-white sm:p-5" data-testid="tech-now">
      {i.status === "en_cours" ? (
        <span className="inline-flex items-center gap-1.5 rounded-md bg-warn-fill px-2 py-0.5 text-xs font-bold">
          <span className="size-1.5 rounded-full bg-white" /> En cours
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 rounded-md bg-white/15 px-2 py-0.5 text-xs font-bold">Prochaine · {formatTime(i.scheduledStart!, tz).replace(":", " h ")}</span>
      )}
      <h2 className="mt-2 text-xl font-bold leading-tight sm:text-2xl">
        {i.title.toLowerCase().startsWith(interventionTypeLabel(i.type).toLowerCase()) ? i.title : `${interventionTypeLabel(i.type)} · ${i.title}`}
      </h2>
      <p className="mt-1 text-sm text-glacier-300">
        {i.clientName}
        {i.siteAddress ? ` · ${i.siteAddress}` : i.siteCity ? ` · ${i.siteCity}` : ""}
      </p>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-white/85">
        {i.equipmentCount > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <Icon name="box" className="size-4" /> {i.equipmentCount} appareil{i.equipmentCount > 1 ? "s" : ""}
          </span>
        )}
        {i.clientPhone && (
          <a href={`tel:${i.clientPhone}`} className="inline-flex items-center gap-1.5 underline-offset-2 hover:underline">
            <Icon name="phone" className="size-4" /> {i.clientPhone}
          </a>
        )}
      </p>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {dest ? (
          <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`} target="_blank" rel="noopener noreferrer" className={cx(big, "bg-white/10 hover:bg-white/15")}>
            <Icon name="pin" /> Y aller
          </a>
        ) : (
          <span className={cx(big, "bg-white/5 text-white/40")}>
            <Icon name="pin" /> Y aller
          </span>
        )}
        <Link href={`/interventions/${i.id}#photos`} className={cx(big, "bg-white/10 hover:bg-white/15")}>
          <Icon name="camera" /> Photo
        </Link>
        <Link href={`/interventions/${i.id}#terminer`} className={cx(big, "bg-white text-ink hover:bg-slate-100")}>
          <Icon name="check" /> Terminer
        </Link>
      </div>
    </section>
  );
}

function MiniCard({ i, tz, state }: { i: PlanningItem; tz: string; state: { tone: "ok" | "warn" | "late"; label: string } | null }) {
  return (
    <Link
      href={`/interventions/${i.id}`}
      title={`${interventionTypeLabel(i.type)} · ${i.title}`}
      className={cx("block rounded-lg border-l-4 px-2 py-1.5 text-left leading-tight hover:shadow-sm", i.status === "annulee" && "opacity-40", state?.tone === "ok" && "opacity-60", state?.tone === "late" && "ring-1 ring-late", state?.tone === "warn" && "ring-1 ring-warn-fill")}
      style={{ borderLeftColor: typeColor(i.type), background: `color-mix(in srgb, ${typeColor(i.type)} 10%, white)` }}
    >
      <span className="flex items-center gap-1.5">
        <span className="num text-sm">{i.scheduledStart ? formatTime(i.scheduledStart, tz).replace(":", "h") : "—"}</span>
        {state && <span className={cx("rounded px-1 text-[10px] font-bold", state.tone === "warn" ? "bg-warn-fill text-white" : `tone-${state.tone}`)}>{state.label}</span>}
      </span>
      <span className="block truncate text-xs font-bold">{i.clientName}</span>
      <span className="block truncate text-[11px] text-slate-600">{i.siteCity ?? i.title}</span>
    </Link>
  );
}

function PlanningCard({ i, tz, showTech, state }: { i: PlanningItem; tz: string; showTech: boolean; state: { tone: "ok" | "warn" | "late"; label: string } | null }) {
  return (
    <Link
      href={`/interventions/${i.id}`}
      className={cx("block rounded-xl border-l-4 bg-white p-2.5 ring-1 ring-line hover:ring-brand-300", i.status === "annulee" && "opacity-50", state?.tone === "ok" && "opacity-70")}
      style={{ borderLeftColor: typeColor(i.type) }}
    >
      <span className="flex items-center gap-2 text-xs font-bold text-slate-500">
        <span className="num text-sm text-ink">{i.scheduledStart ? `${formatTime(i.scheduledStart, tz)}${i.scheduledEnd ? `–${formatTime(i.scheduledEnd, tz)}` : ""}` : "Sans date"}</span>
        <span className="truncate">{interventionTypeLabel(i.type)}</span>
        {state && (
          <Chip tone={state.tone} className="ml-auto">
            {state.label}
          </Chip>
        )}
      </span>
      <span className="mt-0.5 block truncate font-bold">{i.clientName}</span>
      <span className="block truncate text-sm text-slate-600">
        {i.title}
        {i.siteCity ? ` · ${i.siteCity}` : ""}
      </span>
      {(i.status === "annulee" || showTech) && (
        <span className="mt-1 flex flex-wrap items-center gap-1.5">
          {i.status === "annulee" && <InterventionStatusBadge status={i.status} />}
          {showTech && i.technicians.length > 0 && <span className="text-xs text-slate-500">{i.technicians.map((t) => t.name).join(", ")}</span>}
          {showTech && i.technicians.length === 0 && <Chip tone="warn">Sans technicien</Chip>}
        </span>
      )}
    </Link>
  );
}
