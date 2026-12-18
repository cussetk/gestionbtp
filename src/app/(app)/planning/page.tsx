import type { Metadata } from "next";
import Link from "@/components/link";
import { requireActiveSession, toCtx } from "@/lib/session";
import { can, ForbiddenError } from "@/lib/permissions";
import { addDays, formatDayLong, formatDayShort, formatTime, localDate, weekStart, zonedToUtc } from "@/lib/dates";
import { interventionTypeLabel } from "@/lib/fluids";
import { listInterventions, type PlanningItem } from "@/server/interventions";
import { teamOptions } from "@/server/members";
import { EmptyState, Fab, Icon, PageHeader, cx } from "@/components/ui";
import { InterventionStatusBadge } from "@/components/terrain/badges";
import { ResourcesView, rangeDays } from "@/components/planning/resources-view";
import { absencesBetween, teamMembers } from "@/server/hr";
import { listAssets, listBookings } from "@/server/assets";

export const metadata: Metadata = { title: "Planning" };

const TYPE_DOT: Record<string, string> = {
  installation: "bg-violet-500",
  mise_en_service: "bg-violet-400",
  entretien: "bg-emerald-500",
  depannage: "bg-red-500",
  controle_etancheite: "bg-sky-500",
  demontage: "bg-slate-500",
  visite: "bg-amber-500",
  autre: "bg-slate-400",
};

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
    <nav aria-label="Vue" className="flex rounded-xl bg-slate-200/60 p-1">
      {[
        ["semaine", "Semaine", "calendar"],
        ["ressources", "Ressources", "timeline"],
      ].map(([k, l, icon]) => (
        <Link
          key={k}
          href={`/planning?semaine=${monday}${k === "ressources" ? "&vue=ressources" : ""}`}
          aria-current={(k === "ressources") === resources ? "page" : undefined}
          className={cx("flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-bold", (k === "ressources") === resources ? "bg-white shadow-sm" : "text-slate-600")}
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
          <div className="flex items-center rounded-xl bg-white ring-1 ring-slate-200">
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
  const [week, unscheduled] = await Promise.all([
    listInterventions(ctx, { from: zonedToUtc(`${monday}T00:00`, tz), to: zonedToUtc(`${addDays(monday, 7)}T00:00`, tz), technicianId: tech }),
    listInterventions(ctx, { unscheduled: true, technicianId: tech, status: ["planifiee", "en_cours"] }),
  ]);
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

  return (
    <>
      <PageHeader title="Planning" subtitle={office ? "Interventions de l'équipe" : "Vos interventions"} primary={{ href: "/interventions/nouvelle", label: "Nouvelle intervention" }} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {viewSwitch}
        <div className="flex items-center rounded-xl bg-white ring-1 ring-slate-200">
          <Link href={q({ semaine: addDays(monday, -7) })} aria-label="Semaine précédente" className="grid size-11 place-items-center text-brand-700">
            <Icon name="back" />
          </Link>
          <span className="min-w-36 px-1 text-center text-sm font-bold">{weekLabel}</span>
          <Link href={q({ semaine: addDays(monday, 7) })} aria-label="Semaine suivante" className="grid size-11 place-items-center text-brand-700">
            <Icon name="chevron" />
          </Link>
        </div>
        {monday !== weekStart(today) && (
          <Link href={q({ semaine: today })} className="flex h-11 items-center rounded-xl px-3 text-sm font-bold text-brand-700 ring-1 ring-brand-200">
            Aujourd&apos;hui
          </Link>
        )}
        {office && team.length > 1 && (
          <nav aria-label="Technicien" className="-mx-4 flex w-full gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:w-auto lg:px-0">
            <Link href={q({ tech: undefined })} aria-current={!tech ? "page" : undefined} className={cx("flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-bold", !tech ? "bg-glacier-950 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200")}>
              Toute l&apos;équipe
            </Link>
            {team.map((t) => (
              <Link key={t.id} href={q({ tech: t.id })} aria-current={tech === t.id ? "page" : undefined} className={cx("flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-bold", tech === t.id ? "bg-glacier-950 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200")}>
                {t.name}
              </Link>
            ))}
          </nav>
        )}
      </div>

      <div className="grid gap-3 lg:grid-cols-7 lg:gap-2">
        {days.map((d) => {
          const items = byDay.get(d) ?? [];
          const isToday = d === today;
          return (
            <section key={d} aria-label={formatDayLong(d)} className={cx("rounded-2xl p-2 lg:min-h-48", isToday ? "bg-brand-50 ring-2 ring-brand-300" : "bg-slate-100/70", items.length === 0 && !isToday && "max-lg:py-1")}>
              <header className="flex items-center justify-between px-1 pb-1">
                <h2 className={cx("text-sm font-bold capitalize", isToday ? "text-brand-800" : "text-slate-600")}>
                  <span className="lg:hidden">{formatDayLong(d)}</span>
                  <span className="hidden lg:inline">{formatDayShort(d)}</span>
                </h2>
                <Link href={`/interventions/nouvelle?date=${d}`} aria-label={`Ajouter une intervention le ${formatDayLong(d)}`} className="grid size-9 place-items-center rounded-full text-brand-700 hover:bg-white">
                  <Icon name="plus" className="size-4" />
                </Link>
              </header>
              {items.length === 0 ? (
                <p className="px-1 pb-1 text-xs text-slate-400">Rien de prévu</p>
              ) : (
                <ul className="space-y-2">
                  {items.map((i) => (
                    <li key={i.id}>
                      <PlanningCard i={i} tz={tz} showTech={office && !tech} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      <section className="mt-6">
        <h2 className="mb-2 text-lg font-bold">À planifier</h2>
        {unscheduled.length === 0 ? (
          <EmptyState title="Tout est planifié">Les interventions sans date apparaissent ici.</EmptyState>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {unscheduled.map((i) => (
              <li key={i.id}>
                <PlanningCard i={i} tz={tz} showTech={office} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <Fab href="/interventions/nouvelle" label="Intervention" />
    </>
  );
}

function PlanningCard({ i, tz, showTech }: { i: PlanningItem; tz: string; showTech: boolean }) {
  return (
    <Link href={`/interventions/${i.id}`} className={cx("block rounded-xl bg-white p-3 shadow-sm ring-1 ring-slate-200 hover:ring-brand-300", i.status === "annulee" && "opacity-50")}>
      <span className="flex items-center gap-2 text-xs font-bold text-slate-500">
        <span className={cx("size-2.5 shrink-0 rounded-full", TYPE_DOT[i.type])} aria-hidden />
        {i.scheduledStart ? `${formatTime(i.scheduledStart, tz)}${i.scheduledEnd ? `–${formatTime(i.scheduledEnd, tz)}` : ""}` : "Sans date"}
        <span className="truncate">{interventionTypeLabel(i.type)}</span>
      </span>
      <span className="mt-1 block truncate font-bold">{i.clientName}</span>
      <span className="block truncate text-sm text-slate-600">{i.title}</span>
      {i.siteCity && <span className="block truncate text-xs text-slate-500">{i.siteCity}</span>}
      <span className="mt-1 flex flex-wrap items-center gap-1.5">
        {i.status !== "planifiee" && <InterventionStatusBadge status={i.status} />}
        {showTech && i.technicians.length > 0 && <span className="text-xs text-slate-500">{i.technicians.map((t) => t.name).join(", ")}</span>}
        {showTech && i.technicians.length === 0 && <span className="text-xs font-bold text-amber-700">Sans technicien</span>}
      </span>
    </Link>
  );
}
