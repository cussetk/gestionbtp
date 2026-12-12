/** Blocs « Équipements » et « Interventions » réutilisés sur les fiches client, lieu et devis. */
import Link from "@/components/link";
import { formatDate } from "@/lib/dates";
import { equipmentKindLabel, fluidLabel, formatKg, interventionTypeLabel } from "@/lib/fluids";
import type { PlanningItem } from "@/server/interventions";
import { Card, Icon, SectionTitle } from "../ui";
import { InterventionStatusBadge, LeakBadge } from "./badges";

type Eq = {
  id: string;
  kind: string;
  brand: string | null;
  model: string | null;
  location: string | null;
  serial: string | null;
  refrigerant: string | null;
  chargeGrams: number | null;
  nextLeakCheckOn: string | null;
  leakOpen: boolean;
  status: string;
  siteCity?: string | null;
};

export function EquipmentSection({
  rows,
  today,
  newHref,
  labelsHref,
}: {
  rows: Eq[];
  today: string;
  newHref: string | null;
  labelsHref: string | null;
}) {
  return (
    <>
      <SectionTitle
        action={
          <span className="flex">
            {labelsHref && rows.length > 0 && (
              <a href={labelsHref} target="_blank" rel="noopener" className="flex min-h-11 items-center px-2 text-sm font-bold text-brand-700">
                Étiquettes QR
              </a>
            )}
            {newHref && (
              <Link href={newHref} className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-brand-700">
                <Icon name="plus" className="size-4" /> Équipement
              </Link>
            )}
          </span>
        }
      >
        Équipements ({rows.length})
      </SectionTitle>
      {rows.length === 0 ? (
        <Card className="text-sm text-slate-500">Aucun équipement enregistré.</Card>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          {rows.map((e) => (
            <li key={e.id}>
              <Link href={`/parc/${e.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 active:bg-slate-50">
                <Icon name="box" className="size-5 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {[e.brand, e.model].filter(Boolean).join(" ") || equipmentKindLabel(e.kind)}
                    {e.location && <span className="font-normal text-slate-500">, {e.location}</span>}
                  </span>
                  <span className="block truncate text-xs text-slate-500">
                    {[e.status === "hors_service" ? "Hors service" : null, e.serial && `N° ${e.serial}`, e.refrigerant && `${fluidLabel(e.refrigerant)} ${formatKg(e.chargeGrams)}`].filter(Boolean).join(", ")}
                  </span>
                  {e.status === "en_service" && <LeakBadge nextOn={e.nextLeakCheckOn} today={today} leakOpen={e.leakOpen} className="mt-0.5" />}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function InterventionSection({ rows, tz, newHref, title = "Interventions" }: { rows: PlanningItem[]; tz: string; newHref: string | null; title?: string }) {
  return (
    <>
      <SectionTitle
        action={
          newHref && (
            <Link href={newHref} className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-brand-700">
              <Icon name="plus" className="size-4" /> Intervention
            </Link>
          )
        }
      >
        {title}
      </SectionTitle>
      {rows.length === 0 ? (
        <Card className="text-sm text-slate-500">Aucune intervention.</Card>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          {rows.slice(0, 12).map((i) => (
            <li key={i.id}>
              <Link href={`/interventions/${i.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 active:bg-slate-50">
                <Icon name="calendar" className="size-5 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {interventionTypeLabel(i.type)} : {i.title}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {[i.number, i.scheduledStart ? formatDate(i.scheduledStart, tz) : "À planifier", i.technicians.map((t) => t.name).join(", ")].filter(Boolean).join(", ")}
                  </span>
                </span>
                <InterventionStatusBadge status={i.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
