/**
 * Planning des ressources : une ligne par personne et par matériel, deux semaines en colonnes.
 * Personnes : interventions du jour et absences. Matériel : mises à disposition en barres.
 * Les chevauchements (matériel à deux endroits, intervention pendant un congé) sont en rouge.
 */
import Link from "@/components/link";
import { addDays, formatDayLong, formatIsoDate, formatTime, localDate } from "@/lib/dates";
import { LEAVE_KINDS, bookingEnd, type LeaveKind } from "@/lib/hr";
import type { PlanningItem } from "@/server/interventions";
import type { LeaveRow, TeamMember } from "@/server/hr";
import type { BookingRow } from "@/server/assets";
import { Icon, cx } from "../ui";

type Asset = { id: string; name: string; kind: string; status: string };

const DOW = ["di", "lu", "ma", "me", "je", "ve", "sa"];

function dayNum(d: string) {
  return Number(d.slice(8, 10));
}

export function ResourcesView({
  days,
  today,
  tz,
  members,
  interventions,
  leaves,
  assets,
  bookings,
  canBook,
}: {
  days: string[];
  today: string;
  tz: string;
  members: TeamMember[];
  interventions: PlanningItem[];
  leaves: LeaveRow[];
  assets: Asset[];
  bookings: BookingRow[];
  canBook: boolean;
}) {
  const first = days[0];
  const last = days[days.length - 1];
  const col = (d: string) => days.indexOf(d) + 2;
  const byDay = (userId: string, d: string) => interventions.filter((i) => i.scheduledStart && localDate(tz, i.scheduledStart) === d && i.technicians.some((t) => t.id === userId) && i.status !== "annulee");
  const leaveOn = (userId: string, d: string) => leaves.find((l) => l.userId === userId && l.startOn <= d && l.endOn >= d);
  const bookingConflict = (b: BookingRow) => bookings.some((o) => o.id !== b.id && o.assetId === b.assetId && o.startOn <= bookingEnd(b) && b.startOn <= bookingEnd(o));
  const gridCols = { gridTemplateColumns: `12rem repeat(${days.length}, minmax(0, 1fr))` };

  const header = (
    <div className="grid border-b border-slate-200 bg-white" style={gridCols}>
      <div className="sticky left-0 z-10 bg-white px-3 py-2 text-xs font-bold uppercase tracking-wide text-slate-400" />
      {days.map((d) => {
        const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
        return (
          <div key={d} className={cx("border-l border-slate-100 px-1 py-2 text-center", d === today && "bg-brand-50", dow === 0 && "bg-slate-50")}>
            <span className="block text-[11px] text-slate-500">{DOW[dow]}</span>
            <span className={cx("mx-auto grid size-7 place-items-center rounded-full text-sm font-bold", d === today ? "bg-brand-600 text-white" : "text-slate-700")}>{dayNum(d)}</span>
          </div>
        );
      })}
    </div>
  );

  const backdrop = (rowKey: string) =>
    days.map((d) => {
      const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
      return <div key={`${rowKey}-${d}`} className={cx("border-l border-slate-100", d === today && "bg-brand-50/60", dow === 0 && "bg-slate-50")} style={{ gridColumn: col(d), gridRow: 1 }} />;
    });

  return (
    <div data-testid="resources-view">
      {/* Ordinateur et tablette : grille */}
      <div className="hidden overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 md:block">
        <div className="min-w-[60rem]">
          {header}
          <SectionRow label="Équipe" cols={gridCols} />
          {members.map((m) => (
            <div key={m.userId} className="relative grid min-h-16 border-b border-slate-100" style={gridCols} data-testid={`res-member-${m.userId}`}>
              <Link href={`/equipe/${m.userId}`} className="sticky left-0 z-10 flex items-center gap-2 bg-white px-3 py-2 hover:text-brand-700" style={{ gridColumn: 1, gridRow: 1 }}>
                <span className={cx("grid size-8 shrink-0 place-items-center rounded-lg text-xs font-bold text-white", m.kind === "sous_traitant" ? "bg-copper-500" : "bg-glacier-900")}>
                  {m.kind === "sous_traitant" ? <Icon name="truck" className="size-4" /> : m.fullName.slice(0, 1)}
                </span>
                <span className="min-w-0 truncate text-sm font-bold">{m.fullName}</span>
              </Link>
              {backdrop(m.userId)}
              {days.map((d) => {
                const items = byDay(m.userId, d);
                const leave = leaveOn(m.userId, d);
                const clash = !!leave && leave.status === "acceptee" && items.length > 0;
                if (!items.length && !leave) return null;
                return (
                  <div key={d} className="relative z-[1] space-y-1 p-1" style={{ gridColumn: col(d), gridRow: 1 }}>
                    {leave && (
                      <div
                        title={`${LEAVE_KINDS[leave.kind as LeaveKind] ?? leave.kind}${leave.status === "demande" ? " (à valider)" : ""}`}
                        className={cx(
                          "flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-bold",
                          leave.status === "demande" ? "border border-dashed border-sky-400 text-sky-800" : "bg-[repeating-linear-gradient(135deg,#e0f2fe_0_6px,#f0f9ff_6px_12px)] text-sky-900",
                        )}
                      >
                        <Icon name="sun" className="size-3 shrink-0" />
                        <span className="truncate">{leave.kind === "conges_payes" ? "Congé" : (LEAVE_KINDS[leave.kind as LeaveKind] ?? "Absent")}</span>
                      </div>
                    )}
                    {items.slice(0, 2).map((i) => (
                      <Link
                        key={i.id}
                        href={`/interventions/${i.id}`}
                        className={cx("block truncate rounded-md px-1.5 py-1 text-[11px] font-bold ring-1", clash ? "bg-red-50 text-red-900 ring-red-300" : "bg-brand-50 text-brand-900 ring-brand-100 hover:ring-brand-300")}
                        title={`${i.scheduledStart ? `${formatTime(i.scheduledStart, tz)} · ` : ""}${i.clientName} · ${i.title}`}
                      >
                        {i.clientName}
                      </Link>
                    ))}
                    {items.length > 2 && <span className="block px-1 text-[11px] font-bold text-slate-500">+{items.length - 2}</span>}
                  </div>
                );
              })}
            </div>
          ))}
          <SectionRow label="Matériel" cols={gridCols} />
          {assets.length === 0 && <p className="px-3 py-4 text-sm text-slate-500">Aucun matériel enregistré.</p>}
          {assets.map((a) => {
            const mine = bookings.filter((b) => b.assetId === a.id);
            return (
              <div key={a.id} className="relative grid min-h-14 border-b border-slate-100" style={gridCols} data-testid={`res-asset-${a.id}`}>
                <Link href={`/materiel/${a.id}?onglet=dispo`} className="sticky left-0 z-10 flex items-center gap-2 bg-white px-3 py-2 hover:text-brand-700" style={{ gridColumn: 1, gridRow: 1 }}>
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-700">
                    <Icon name={a.kind === "vehicule" ? "truck" : "tool"} className="size-4" />
                  </span>
                  <span className="min-w-0 truncate text-sm font-bold">{a.name}</span>
                  {a.status === "en_panne" && <span className="rounded bg-red-50 px-1 text-[10px] font-bold text-red-700">panne</span>}
                </Link>
                {backdrop(a.id)}
                {mine.map((b) => {
                  const s = b.startOn < first ? first : b.startOn;
                  const end = bookingEnd(b);
                  const e = end > last ? last : end;
                  if (e < s) return null;
                  const clash = bookingConflict(b);
                  return (
                    <Link
                      key={b.id}
                      href={`/materiel/${a.id}?onglet=dispo`}
                      className={cx(
                        "relative z-[1] my-2 flex items-center truncate px-2 text-xs font-bold text-white shadow-sm",
                        clash ? "bg-red-600" : b.returnedOn ? "bg-slate-400" : "bg-brand-600 hover:bg-brand-700",
                        b.startOn >= first ? "ml-1 rounded-l-lg" : "",
                        end <= last ? "mr-1 rounded-r-lg" : "",
                      )}
                      style={{ gridColumn: `${col(s)} / ${col(e) + 1}`, gridRow: 1 }}
                      title={`${b.where} · du ${formatIsoDate(b.startOn, "medium")} au ${formatIsoDate(end, "medium")}`}
                    >
                      <span className="truncate">
                        {clash && "⚠ "}
                        {b.where}
                      </span>
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* Téléphone : liste par ressource */}
      <div className="space-y-4 md:hidden">
        <section>
          <h2 className="mb-2 px-1 text-[15px] font-bold text-slate-700">Matériel</h2>
          <ul className="space-y-2">
            {assets.map((a) => {
              const mine = bookings.filter((b) => b.assetId === a.id);
              return (
                <li key={a.id} className="glass rounded-2xl bg-white p-3 ring-1 ring-slate-200">
                  <Link href={`/materiel/${a.id}?onglet=dispo`} className="flex items-center gap-2 font-bold">
                    <Icon name={a.kind === "vehicule" ? "truck" : "tool"} className="size-4 text-slate-500" /> {a.name}
                  </Link>
                  {mine.length === 0 ? (
                    <p className="mt-1 text-sm text-emerald-700">Libre sur ces deux semaines</p>
                  ) : (
                    <ul className="mt-1 space-y-1 text-sm">
                      {mine.map((b) => (
                        <li key={b.id} className={cx("flex gap-2", bookingConflict(b) && "font-bold text-red-700")}>
                          <span className="shrink-0 tabular-nums text-slate-500">
                            {formatIsoDate(b.startOn, "medium").replace(/ \d{4}$/, "")} → {formatIsoDate(bookingEnd(b), "medium").replace(/ \d{4}$/, "")}
                          </span>
                          <span className="truncate">{b.where}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
        <section>
          <h2 className="mb-2 px-1 text-[15px] font-bold text-slate-700">Équipe</h2>
          <ul className="space-y-2">
            {members.map((m) => {
              const ls = leaves.filter((l) => l.userId === m.userId);
              const count = interventions.filter((i) => i.technicians.some((t) => t.id === m.userId) && i.status !== "annulee").length;
              return (
                <li key={m.userId} className="glass rounded-2xl bg-white p-3 ring-1 ring-slate-200">
                  <Link href={`/equipe/${m.userId}`} className="font-bold">
                    {m.fullName}
                  </Link>
                  <p className="text-sm text-slate-600">
                    {count} intervention{count > 1 ? "s" : ""}
                    {ls.map((l) => ` · ${l.status === "demande" ? "congé demandé" : "absent"} du ${formatDayLong(l.startOn)} au ${formatDayLong(l.endOn)}`).join("")}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-slate-500">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-5 rounded bg-brand-600" /> Sur chantier
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-5 rounded bg-slate-400" /> Rentré au dépôt
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-5 rounded bg-red-600" /> Conflit de dates
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-5 rounded bg-[repeating-linear-gradient(135deg,#bae6fd_0_4px,#f0f9ff_4px_8px)]" /> Congé
        </span>
        {canBook && <span>Cliquez sur un matériel pour le mettre à disposition.</span>}
      </p>
    </div>
  );
}

function SectionRow({ label, cols }: { label: string; cols: React.CSSProperties }) {
  return (
    <div className="grid border-b border-slate-200 bg-slate-50" style={cols}>
      <div className="sticky left-0 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-500">{label}</div>
    </div>
  );
}

export function rangeDays(start: string, n = 14): string[] {
  return Array.from({ length: n }, (_, i) => addDays(start, i));
}
