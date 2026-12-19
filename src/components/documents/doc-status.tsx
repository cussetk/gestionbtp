import { STATUS_LABELS, type DisplayStatus } from "@/lib/documents";
import { cx } from "../ui";

const TONES = {
  // Sémantique unique : rouge = en retard, orange = à faire vite, vert = fait (toujours avec le mot).
  slate: "bg-slate-100 text-slate-700",
  amber: "tone-warn",
  sky: "tone-info",
  emerald: "tone-ok",
  red: "tone-late",
  violet: "tone-warn",
} as const;

export function DocStatusBadge({ status, className }: { status: DisplayStatus; className?: string }) {
  const s = STATUS_LABELS[status];
  return <span className={cx("inline-flex shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-bold", TONES[s.tone], className)}>{s.label}</span>;
}
