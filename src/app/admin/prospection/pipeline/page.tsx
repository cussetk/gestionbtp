import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import Link from "@/components/link";
import { listProspects } from "@/server/prospects";
import { moveProspectAction } from "@/app/admin/gestion-actions";
import { localDate } from "@/lib/dates";
import { PROSPECT_STAGES, nextStage, prevStage, stageLabel } from "@/lib/prospects";
import { DueLabel, PriorityDot } from "@/components/admin/prospect-ui";
import { Icon, cx } from "@/components/ui";

export const metadata: Metadata = { title: "Pipeline" };

export default async function ProspectionPipeline() {
  await requireAdmin("prospection");
  const today = localDate("America/Guadeloupe");
  const all = await listProspects({ today, includeClosed: true });
  const columns = PROSPECT_STAGES.filter((s) => s.key !== "perdu");
  const lost = all.filter((p) => p.stage === "perdu").length;

  return (
    <>
      <div className="-mx-4 overflow-x-auto px-4 pb-2">
        <div className="grid min-w-[60rem] grid-cols-6 gap-2" data-testid="pipeline">
          {columns.map((col) => {
            const items = all.filter((p) => p.stage === col.key);
            return (
              <section key={col.key} className="flex min-h-[24rem] flex-col rounded-2xl bg-slate-100/80 p-2 ring-1 ring-slate-200/60" data-stage={col.key}>
                <h2 className="flex items-center justify-between px-2 pb-2 pt-1 text-sm font-bold text-slate-700">
                  {col.label}
                  <span className="rounded-full bg-white px-2 text-xs tabular-nums text-slate-600 ring-1 ring-slate-200">{items.length}</span>
                </h2>
                <ul className="flex flex-col gap-2">
                  {items.map((p) => {
                    const prev = prevStage(p.stage);
                    const next = nextStage(p.stage);
                    return (
                      <li key={p.id} className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
                        <Link href={`/admin/prospection/${p.id}`} className="block">
                          <span className="block truncate font-semibold leading-tight">{p.company}</span>
                          <span className="block truncate text-xs text-slate-500">{[p.contactName, p.city].filter(Boolean).join(" · ") || "—"}</span>
                        </Link>
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <DueLabel on={p.nextActionOn} today={today} />
                          <PriorityDot priority={p.priority} />
                        </div>
                        <div className="mt-2 flex gap-1 border-t border-slate-100 pt-2">
                          {prev && (
                            <form action={moveProspectAction}>
                              <input type="hidden" name="id" value={p.id} />
                              <input type="hidden" name="stage" value={prev} />
                              <button type="submit" title={`Revenir à « ${stageLabel(prev)} »`} aria-label={`Revenir à ${stageLabel(prev)}`} className="grid size-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100">
                                <Icon name="back" className="size-4" />
                              </button>
                            </form>
                          )}
                          {next && (
                            <form action={moveProspectAction} className="flex-1">
                              <input type="hidden" name="id" value={p.id} />
                              <input type="hidden" name="stage" value={next} />
                              <button type="submit" className={cx("flex h-8 w-full items-center justify-end gap-1 rounded-lg px-2 text-xs font-bold text-brand-700 hover:bg-brand-50")}>
                                {stageLabel(next)}
                                <Icon name="chevron" className="size-4" />
                              </button>
                            </form>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
      {lost > 0 && (
        <p className="mt-3 text-sm text-slate-500">
          <Link href="/admin/prospection/liste?etape=perdu" className="font-medium text-brand-700">
            {lost} prospect{lost > 1 ? "s" : ""} perdu{lost > 1 ? "s" : ""}
          </Link>{" "}
          (hors pipeline)
        </p>
      )}
    </>
  );
}
