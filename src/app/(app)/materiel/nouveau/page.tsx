import type { Metadata } from "next";
import { requirePermission } from "@/lib/session";
import { PageHeader } from "@/components/ui";
import { AssetForm } from "@/components/assets/asset-forms";

export const metadata: Metadata = { title: "Ajouter du matériel" };

export default async function NewAssetPage() {
  await requirePermission("materiel.gerer");
  return (
    <div className="lg:max-w-3xl">
      <PageHeader title="Ajouter du matériel" subtitle="Groupe électrogène, véhicule, nacelle, station de récupération…" back="/materiel" />
      <AssetForm mode="create" initial={{ id: crypto.randomUUID(), kind: "groupe_electrogene" }} />
    </div>
  );
}
