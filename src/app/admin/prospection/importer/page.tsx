import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { IMPORT_COLUMNS } from "@/lib/prospects";
import { ImportForm } from "@/components/admin/prospect-forms";
import { Panel } from "@/components/admin/admin-ui";

export const metadata: Metadata = { title: "Importer des prospects" };

const NAMES: Record<string, string> = {
  company: "Entreprise",
  contactName: "Contact",
  phone: "Téléphone",
  email: "E-mail",
  city: "Commune",
  trade: "Métier",
  size: "Taille",
  website: "Site",
  siren: "SIREN",
  notes: "Notes",
};

export default async function ImportProspects() {
  await requireAdmin("prospection");
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
      <Panel title="Importer une liste">
        <ImportForm />
      </Panel>
      <Panel title="Colonnes reconnues">
        <p className="mb-2 text-sm text-slate-600">Les doublons (même téléphone, même e-mail, ou même nom dans la même commune) sont ignorés. Tous les prospects importés sont à contacter aujourd&apos;hui.</p>
        <dl className="space-y-1.5 text-sm">
          {Object.entries(IMPORT_COLUMNS).map(([k, aliases]) => (
            <div key={k} className="flex gap-2">
              <dt className="w-24 shrink-0 font-bold">{NAMES[k] ?? k}</dt>
              <dd className="text-slate-500">{aliases.join(", ")}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  );
}
