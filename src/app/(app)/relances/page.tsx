import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { OPPORTUNITY_KINDS } from "@/lib/opportunities";
import { getOpportunitySettings, listOpportunities } from "@/server/opportunities";
import { EmptyState, PageHeader, cx } from "@/components/ui";
import { OpportunityCard, OpportunitySettingsForm } from "@/components/relances/opportunity-card";

export const metadata: Metadata = { title: "Relances" };

export default async function RemindersPage({ searchParams }: PageProps<"/relances">) {
  const session = await requirePermission("relances.envoyer");
  const ctx = toCtx(session);
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const view = one(sp.vue);
  const settingsView = view === "reglages";
  const kind = OPPORTUNITY_KINDS.find((k) => k.key === view)?.key;
  const [{ items }, settings] = await Promise.all([settingsView ? Promise.resolve({ items: [] }) : listOpportunities(ctx), settingsView ? getOpportunitySettings(ctx) : Promise.resolve(null)]);
  const all = settingsView ? [] : items;
  const visible = kind ? all.filter((i) => i.kind === kind) : all;
  const tab = (key: string | undefined, label: string, n?: number) => {
    const active = (key ?? "") === (view ?? "");
    return (
      <Link
        key={key ?? "tous"}
        href={key ? `/relances?vue=${key}` : "/relances"}
        aria-current={active ? "page" : undefined}
        className={cx("flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-bold", active ? "bg-glacier-950 text-white" : "bg-white text-slate-600 ring-1 ring-line")}
      >
        {label}
        {n != null && <span className={cx("tabular-nums", active ? "text-glacier-300" : "text-slate-400")}>{n}</span>}
      </Link>
    );
  };

  return (
    <>
      <PageHeader title="Relances" subtitle="Clients à recontacter : le message est prêt, vous l'envoyez en un clic" />
      <nav aria-label="Filtrer" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
        {tab(undefined, "Tout", settingsView ? undefined : all.length)}
        {OPPORTUNITY_KINDS.map((k) => tab(k.key, k.label, settingsView ? undefined : all.filter((i) => i.kind === k.key).length))}
        {tab("reglages", "Réglages")}
      </nav>
      {settingsView && settings ? (
        <OpportunitySettingsForm initial={settings} />
      ) : visible.length === 0 ? (
        <EmptyState title="Personne à relancer pour l'instant">
          {kind ? OPPORTUNITY_KINDS.find((k) => k.key === kind)?.hint : "Les entretiens à proposer, devis sans réponse et factures en retard apparaîtront ici."}
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {visible.map((o) => (
            <OpportunityCard key={`${o.kind}:${o.refId}`} o={o} />
          ))}
        </ul>
      )}
    </>
  );
}
