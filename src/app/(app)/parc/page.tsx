import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { can } from "@/lib/permissions";
import { equipmentKindLabel, fluidLabel, formatKg } from "@/lib/fluids";
import { listEquipments, type EquipmentFilter } from "@/server/equipments";
import { EmptyState, Fab, Icon, PageHeader, cx } from "@/components/ui";
import { LeakBadge } from "@/components/terrain/badges";

export const metadata: Metadata = { title: "Parc d'équipements" };

const FILTERS: { key: EquipmentFilter; label: string }[] = [
  { key: "tous", label: "En service" },
  { key: "a-controler", label: "À contrôler" },
  { key: "fuite", label: "Fuites" },
  { key: "hors-service", label: "Hors service" },
];

export default async function ParcPage({ searchParams }: PageProps<"/parc">) {
  const session = await requirePermission("clients.voir");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const filter = FILTERS.find((f) => f.key === one(sp.filtre))?.key ?? "tous";
  const q = one(sp.q).slice(0, 80);
  const { rows, today } = await listEquipments(toCtx(session), { filter, q });
  const canEdit = can(session, "parc.modifier");
  const canImport = can(session, "reglages.gerer") && can(session, "clients.modifier") && can(session, "factures.emettre") && can(session, "devis.modifier");

  return (
    <>
      <PageHeader title="Parc d'équipements" subtitle="Appareils posés chez vos clients et contrôles d'étanchéité" primary={canEdit ? { href: "/parc/nouveau", label: "Nouvel équipement" } : undefined} />
      <nav aria-label="Filtrer" className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={f.key === "tous" ? "/parc" : `/parc?filtre=${f.key}`}
            aria-current={f.key === filter ? "page" : undefined}
            className={cx("flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-bold", f.key === filter ? "bg-glacier-950 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200")}
          >
            {f.label}
          </Link>
        ))}
      </nav>
      <form className="mb-4" role="search">
        {filter !== "tous" && <input type="hidden" name="filtre" value={filter} />}
        <label className="relative block">
          <span className="sr-only">Rechercher un équipement</span>
          <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
          <input name="q" defaultValue={q} className="input pl-11" placeholder="Marque, modèle, n° de série, client, ville…" />
        </label>
      </form>
      {rows.length === 0 ? (
        <EmptyState
          title={q ? "Aucun équipement trouvé" : filter === "tous" ? "Aucun équipement" : "Rien à signaler"}
          actions={
            filter === "tous" && !q
              ? [canEdit && { href: "/parc/nouveau", label: "Ajouter un appareil" }, canImport && { href: "/reprise", label: "Importer depuis EBP ou Excel" }]
              : []
          }
        >
          {filter === "tous" && !q
            ? "Le parc liste les climatiseurs de vos clients : date de pose, fluide, charge, entretiens et contrôles d'étanchéité. Ajoutez-les, sortez-les du stock (la fiche se crée seule), ou retrouvez-les dans vos anciennes factures."
            : "Aucun appareil dans cette liste."}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          {rows.map((e) => (
            <li key={e.id}>
              <Link href={`/parc/${e.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-slate-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">
                    {[e.brand, e.model].filter(Boolean).join(" ") || equipmentKindLabel(e.kind)}
                    {e.location && <span className="font-normal text-slate-500">, {e.location}</span>}
                  </span>
                  <span className="block truncate text-sm text-slate-500">
                    {[e.clientName, e.siteCity, equipmentKindLabel(e.kind), e.refrigerant && `${fluidLabel(e.refrigerant)} ${e.chargeGrams != null ? formatKg(e.chargeGrams) : ""}`].filter(Boolean).join(", ")}
                  </span>
                  <LeakBadge nextOn={e.nextLeakCheckOn} today={today} leakOpen={e.leakOpen} className="mt-1" />
                </span>
                <Icon name="chevron" className="size-5 shrink-0 text-slate-400" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {canEdit && <Fab href="/parc/nouveau" label="Équipement" />}
    </>
  );
}
