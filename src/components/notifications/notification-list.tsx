import { notificationType, NOTIFICATION_GROUPS } from "@/lib/notifications";
import { Icon, cx, type IconName } from "../ui";

type Item = { id: string; type: string; title: string; body: string | null; readAt: Date | null; createdAt: Date };

const GROUP_ICON: Record<string, IconName> = { terrain: "calendar", bureau: "doc", equipe: "users", gestionnaire: "shield" };

function ago(d: Date, now: Date, tz: string): string {
  const min = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  if (min < 24 * 60 && new Intl.DateTimeFormat("fr-CA", { timeZone: tz }).format(d) === new Intl.DateTimeFormat("fr-CA", { timeZone: tz }).format(now))
    return new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: tz }).format(d);
  return new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: tz }).format(d);
}

/** Liste des notifications ; un clic marque lue et ouvre la bonne page. */
export function NotificationList({ list, tz }: { list: Item[]; tz: string }) {
  const now = new Date();
  return (
    <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70" data-testid="notifications">
      {list.map((n) => {
        const t = notificationType(n.type);
        return (
          <li key={n.id}>
            <a href={`/n/${n.id}`} className={cx("flex gap-3 px-4 py-3 transition hover:bg-slate-50", !n.readAt && "bg-brand-50/50")} data-unread={n.readAt ? "0" : "1"}>
              <span className={cx("mt-0.5 grid size-9 shrink-0 place-items-center rounded-full", n.readAt ? "bg-slate-100 text-slate-500" : "bg-brand-100 text-brand-700")}>
                <Icon name={GROUP_ICON[t?.group ?? "bureau"]} className="size-[18px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cx("block", n.readAt ? "text-slate-700" : "font-bold text-slate-900")}>{n.title}</span>
                {n.body && <span className="block text-sm text-slate-600">{n.body}</span>}
                <span className="mt-0.5 block text-xs text-slate-500">
                  {ago(n.createdAt, now, tz)}
                  {t ? ` · ${NOTIFICATION_GROUPS[t.group]}` : ""}
                </span>
              </span>
              {!n.readAt && <span className="mt-2 size-2.5 shrink-0 rounded-full bg-brand-600" aria-label="Non lue" />}
            </a>
          </li>
        );
      })}
    </ul>
  );
}
