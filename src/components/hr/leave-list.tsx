/** Liste des congés et absences, avec validation par le bureau et annulation. */
import { leaveCancelAction, leaveDecisionAction } from "@/app/(app)/equipe/rh-actions";
import { LEAVE_KINDS, LEAVE_STATUS, formatDaysX10, type LeaveKind, type LeaveStatus } from "@/lib/hr";
import { formatIsoDate } from "@/lib/dates";
import type { LeaveRow } from "@/server/hr";
import { cx } from "../ui";
import { SubmitButton } from "../submit-button";

const PILL: Record<LeaveStatus, string> = {
  demande: "bg-amber-50 text-amber-900 ring-amber-200",
  acceptee: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  refusee: "bg-red-50 text-red-800 ring-red-200",
  annulee: "bg-slate-100 text-slate-500 ring-slate-200",
};

export function leavePeriod(l: Pick<LeaveRow, "startOn" | "endOn" | "startHalf" | "endHalf">): string {
  const s = `${formatIsoDate(l.startOn, "medium")}${l.startHalf ? " (après-midi)" : ""}`;
  if (l.startOn === l.endOn) return l.endHalf && !l.startHalf ? `${formatIsoDate(l.startOn, "medium")} (matin)` : s;
  return `du ${s} au ${formatIsoDate(l.endOn, "medium")}${l.endHalf ? " (midi)" : ""}`;
}

export function LeaveList({
  leaves,
  canDecide,
  canCancel,
  today,
  showName,
  empty = "Aucun congé ni absence.",
}: {
  leaves: LeaveRow[];
  canDecide: boolean;
  /** Le salarié peut annuler une demande en attente ou un congé pas encore commencé. */
  canCancel: "office" | "self" | false;
  today: string;
  showName?: boolean;
  empty?: string;
}) {
  if (!leaves.length) return <p className="rounded-2xl bg-white px-4 py-6 text-center text-sm text-slate-500 ring-1 ring-slate-200">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200" data-testid="leave-list">
      {leaves.map((l) => {
        const status = l.status as LeaveStatus;
        const cancellable = canCancel === "office" ? status === "demande" || status === "acceptee" : canCancel === "self" && (status === "demande" || (status === "acceptee" && l.startOn > today));
        return (
          <li key={l.id} className="p-3 sm:p-4">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {showName && l.userName && <span className="font-bold">{l.userName}</span>}
              <span className={cx(showName ? "text-slate-700" : "font-bold")}>{LEAVE_KINDS[l.kind as LeaveKind] ?? l.kind}</span>
              <span className={cx("rounded-full px-2.5 py-0.5 text-xs font-bold ring-1", PILL[status])}>{LEAVE_STATUS[status]}</span>
              <span className="ml-auto text-sm font-bold tabular-nums text-slate-700">{formatDaysX10(l.daysX10)}</span>
            </div>
            <p className="mt-0.5 text-sm text-slate-600">
              {leavePeriod(l)}
              {l.comment && <span className="text-slate-500"> · {l.comment}</span>}
              {l.decisionNote && <span className="text-slate-500"> · Réponse : {l.decisionNote}</span>}
            </p>
            {(canDecide && status === "demande") || cancellable ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {canDecide && status === "demande" && (
                  <>
                    <form action={leaveDecisionAction}>
                      <input type="hidden" name="id" value={l.id} />
                      <input type="hidden" name="accept" value="true" />
                      <SubmitButton className="min-h-10 px-4 text-sm" pendingLabel="…">
                        Accepter
                      </SubmitButton>
                    </form>
                    <form action={leaveDecisionAction} className="flex flex-wrap gap-2">
                      <input type="hidden" name="id" value={l.id} />
                      <input type="hidden" name="accept" value="false" />
                      <input name="note" aria-label="Motif du refus" placeholder="Motif (facultatif)" className="input h-10 min-h-0 w-44 py-1 text-sm" />
                      <SubmitButton variant="danger" className="min-h-10 px-4 text-sm" pendingLabel="…">
                        Refuser
                      </SubmitButton>
                    </form>
                  </>
                )}
                {cancellable && (
                  <form action={leaveCancelAction}>
                    <input type="hidden" name="id" value={l.id} />
                    <SubmitButton variant="ghost" className="min-h-10 px-3 text-sm" pendingLabel="…" confirm="Annuler ce congé ?">
                      Annuler
                    </SubmitButton>
                  </form>
                )}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function LeaveBalance({ balance }: { balance: { from: string; to: string; annualX10: number; takenX10: number; pendingX10: number; leftX10: number } }) {
  const pct = balance.annualX10 > 0 ? Math.min(100, (balance.takenX10 / balance.annualX10) * 100) : 0;
  const pend = balance.annualX10 > 0 ? Math.min(100 - pct, (balance.pendingX10 / balance.annualX10) * 100) : 0;
  return (
    <div className="glass rounded-2xl bg-white p-4 ring-1 ring-slate-200" data-testid="leave-balance">
      <p className="text-sm text-slate-500">
        Congés payés du {formatIsoDate(balance.from, "medium")} au {formatIsoDate(balance.to, "medium")}
      </p>
      <p className="mt-1 text-3xl font-bold tabular-nums">
        {formatDaysX10(balance.leftX10)} <span className="text-base font-medium text-slate-500">restants sur {formatDaysX10(balance.annualX10)}</span>
      </p>
      <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
        <div className="h-full bg-brand-600" style={{ width: `${pct}%` }} />
        <div className="h-full bg-amber-400" style={{ width: `${pend}%`, marginLeft: pct ? 2 : 0 }} />
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 text-sm text-slate-600">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-brand-600" aria-hidden /> {formatDaysX10(balance.takenX10)} pris ou prévus
        </span>
        {balance.pendingX10 > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-amber-400" aria-hidden /> {formatDaysX10(balance.pendingX10)} en attente
          </span>
        )}
      </p>
      <p className="mt-2 text-xs text-slate-500">Indicatif : le décompte officiel est celui de la caisse de congés payés du BTP.</p>
    </div>
  );
}
