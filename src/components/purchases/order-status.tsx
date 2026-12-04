import { cx } from "../ui";

const STATUS = {
  brouillon: ["Brouillon", "bg-slate-100 text-slate-700"],
  envoye: ["En attente de livraison", "bg-sky-100 text-sky-800"],
  recu_partiel: ["Reçu en partie", "bg-amber-100 text-amber-800"],
  recu: ["Reçu", "bg-emerald-100 text-emerald-800"],
  annule: ["Annulé", "bg-red-100 text-red-700"],
} as const;

export function OrderStatusBadge({ status, className }: { status: keyof typeof STATUS; className?: string }) {
  const [label, style] = STATUS[status];
  return <span className={cx("inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold", style, className)}>{label}</span>;
}
