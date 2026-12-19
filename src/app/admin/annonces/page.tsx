import type { Metadata } from "next";
import Link from "@/components/link";
import { requireAdmin } from "@/lib/session";
import { ANNOUNCEMENT_KINDS, listAnnouncements } from "@/server/announcements";
import { AnnouncesTabs } from "@/components/admin/annonces-tabs";
import { EmptyState, Icon, PageHeader, cx } from "@/components/ui";

export const metadata: Metadata = { title: "Annonces" };

const STATUS: Record<string, { label: string; tone: string }> = {
  brouillon: { label: "Brouillon", tone: "bg-slate-100 text-slate-700" },
  programmee: { label: "Programmée", tone: "bg-amber-50 text-amber-900" },
  envoi: { label: "Envoi en cours", tone: "bg-sky-50 text-sky-900" },
  envoyee: { label: "Envoyée", tone: "bg-emerald-50 text-emerald-900" },
  retiree: { label: "Retirée", tone: "bg-red-50 text-red-800" },
};

const fmt = (d: Date) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Guadeloupe" }).format(d);
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : "—");

export default async function AnnouncementsPage() {
  await requireAdmin("annonces");
  const list = await listAnnouncements();
  return (
    <>
      <PageHeader
        title="Annonces"
        subtitle="Messages ponctuels à vos clients : maintenance, nouveautés, partenaires"
        action={
          <Link href="/admin/annonces/nouvelle" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-sm font-bold text-white">
            <Icon name="plus" className="size-5" /> Annonce
          </Link>
        }
      />
      <AnnouncesTabs />
      {list.length === 0 ? (
        <EmptyState title="Aucune annonce pour l'instant" actions={[{ href: "/admin/annonces/nouvelle", label: "Écrire une annonce", primary: true }]}>
          Prévenez d&apos;une maintenance, présentez un nouveau module ou l&apos;offre d&apos;un fournisseur partenaire, aux comptes que vous choisissez.
        </EmptyState>
      ) : (
        <div className="overflow-x-auto glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          <table className="w-full min-w-[44rem] text-sm" data-testid="announcements">
            <thead className="border-b border-slate-100 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Annonce</th>
                <th className="px-2 py-2.5 font-medium">État</th>
                <th className="px-2 py-2.5 text-right font-medium">Reçue</th>
                <th className="px-2 py-2.5 text-right font-medium">Lue</th>
                <th className="px-4 py-2.5 text-right font-medium">Ouverte</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5">
                    <Link href={`/admin/annonces/${a.id}`} className="font-medium text-slate-900 hover:text-brand-700">
                      {a.title}
                    </Link>
                    <span className="block text-xs text-slate-500">
                      {ANNOUNCEMENT_KINDS[a.kind as keyof typeof ANNOUNCEMENT_KINDS]?.label ?? a.kind}
                      {a.sentAt ? ` · envoyée le ${fmt(a.sentAt)}` : a.status === "programmee" && a.scheduledAt ? ` · prévue le ${fmt(a.scheduledAt)}` : ""}
                      {a.bannerFrom ? " · bandeau" : ""}
                    </span>
                  </td>
                  <td className="px-2 py-2.5">
                    <span className={cx("inline-flex rounded-full px-2 py-0.5 text-xs font-bold", STATUS[a.status]?.tone)}>{STATUS[a.status]?.label ?? a.status}</span>
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{a.stats.sent || "—"}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{pct(a.stats.read, a.stats.sent)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{pct(a.stats.clicked, a.stats.sent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
