import type { Metadata } from "next";
import Form from "next/form";
import Link from "@/components/link";
import { requireAdmin } from "@/lib/session";
import { actionLabel, adminJournal, listAdmins } from "@/server/admin-security";
import { EmptyState, Icon, PageHeader, cx } from "@/components/ui";

export const metadata: Metadata = { title: "Journal" };

const SECURITY = new Set(["2fa_echec", "2fa_reinitialisee", "2fa_non_exigee", "gestionnaire_ajoute", "gestionnaire_retire", "gestionnaire_role", "suspension"]);

export default async function AdminJournalPage({ searchParams }: PageProps<"/admin/journal">) {
  await requireAdmin("entreprises");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const who = typeof sp.qui === "string" ? sp.qui : "";
  const [events, admins] = await Promise.all([adminJournal({ q: q || undefined, adminId: who || undefined, limit: 300 }), listAdmins()]);

  // Regroupement par jour.
  const days = new Map<string, typeof events>();
  for (const e of events) {
    const k = new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeZone: "America/Guadeloupe" }).format(e.at);
    days.set(k, [...(days.get(k) ?? []), e]);
  }

  return (
    <>
      <PageHeader title="Journal" subtitle="Tout ce que font les gestionnaires : décisions, abonnements, accès, sécurité" />
      <Form action="/admin/journal" className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
          <input type="search" name="q" defaultValue={q} placeholder="Entreprise, action, détail…" aria-label="Rechercher" className="input pl-11" />
        </div>
        <select name="qui" defaultValue={who} className="input sm:w-56" aria-label="Gestionnaire">
          <option value="">Tous les gestionnaires</option>
          {admins.map((a) => (
            <option key={a.id} value={a.id}>
              {a.fullName}
            </option>
          ))}
        </select>
        <button type="submit" className="rounded-xl bg-slate-900 px-5 font-bold text-white max-sm:min-h-12">
          Filtrer
        </button>
      </Form>

      {events.length === 0 ? (
        <EmptyState title="Rien dans le journal" />
      ) : (
        <div className="space-y-5">
          {[...days.entries()].map(([day, list]) => (
            <section key={day}>
              <h2 className="mb-2 px-1 text-sm font-bold capitalize text-slate-500">{day}</h2>
              <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70" data-testid="journal">
                {list.map((e) => (
                  <li key={e.id} className="flex gap-3 px-4 py-2.5 text-sm">
                    <span className="w-12 shrink-0 pt-0.5 text-xs tabular-nums text-slate-400">{new Intl.DateTimeFormat("fr-FR", { timeStyle: "short", timeZone: "America/Guadeloupe" }).format(e.at)}</span>
                    <span className={cx("mt-1.5 size-2 shrink-0 rounded-full", SECURITY.has(e.action) ? "bg-red-500" : "bg-slate-300")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="font-bold">{actionLabel(e.action)}</span>
                      {e.orgId && e.orgName && (
                        <>
                          {" · "}
                          <Link href={`/admin/${e.orgId}`} className="font-medium text-brand-700">
                            {e.orgName}
                          </Link>
                        </>
                      )}
                      {e.detail && <span className="block text-slate-600">{e.detail}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-slate-500">{e.adminName ?? "Client"}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
