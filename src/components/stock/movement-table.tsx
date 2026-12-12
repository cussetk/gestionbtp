import Link from "@/components/link";
import { unitShort } from "@/lib/catalog";
import { formatQuantity } from "@/lib/documents";
import { formatDateTime } from "@/lib/dates";
import type { recentMovements } from "@/server/stock";
import { cx } from "../ui";

const MOVE_LABEL: Record<string, string> = { reception: "Réception", sortie: "Sortie chantier", ajustement: "Ajustement", inventaire: "Inventaire" };

export function MovementTable({ rows, tz, showItem }: { rows: Awaited<ReturnType<typeof recentMovements>>; tz: string; showItem?: boolean }) {
  return (
    <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
      {rows.map((m) => (
        <li key={m.id} className="flex items-center gap-3 px-4 py-3">
          <span className="min-w-0 flex-1">
            {showItem && <span className="block truncate font-bold">{m.itemName}</span>}
            <span className="block text-sm text-slate-600">
              {MOVE_LABEL[m.kind]}
              {m.serial && <span className="font-mono"> {m.serial}</span>}
              {m.orderId && (
                <>
                  {", "}
                  <Link href={`/commandes/${m.orderId}`} className="text-brand-700 underline-offset-2 hover:underline">
                    {m.orderNumber}
                  </Link>
                </>
              )}
              {m.documentId && (
                <>
                  {", "}
                  <Link href={`/documents/${m.documentId}`} className="text-brand-700 underline-offset-2 hover:underline">
                    {m.documentNumber}
                  </Link>
                </>
              )}
              {m.note && `, ${m.note}`}
            </span>
            <span className="block text-xs text-slate-500">{formatDateTime(m.at, tz)}</span>
          </span>
          <span className={cx("shrink-0 font-bold tabular-nums", m.quantityX1000 < 0 ? "text-red-700" : "text-emerald-700")}>
            {m.quantityX1000 > 0 ? "+" : m.quantityX1000 < 0 ? "−" : ""}
            {formatQuantity(Math.abs(m.quantityX1000))} {unitShort(m.unit)}
          </span>
        </li>
      ))}
    </ul>
  );
}
