import { STATUS_LABELS, type DisplayStatus } from "@/lib/documents";
import { cx } from "../ui";

const TONES = {
  slate: "bg-slate-100 text-slate-700",
  amber: "bg-amber-100 text-amber-800",
  sky: "bg-sky-100 text-sky-800",
  emerald: "bg-emerald-100 text-emerald-800",
  red: "bg-red-100 text-red-700",
  violet: "bg-violet-100 text-violet-800",
} as const;

export function DocStatusBadge({ status, className }: { status: DisplayStatus; className?: string }) {
  const s = STATUS_LABELS[status];
  return <span className={cx("inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold", TONES[s.tone], className)}>{s.label}</span>;
}
