import type { Metadata } from "next";
import { requirePermission, toCtx } from "@/lib/session";
import { loadOr404 } from "@/lib/page-helpers";
import { gramsToInput } from "@/lib/fluids";
import { getEquipment } from "@/server/equipments";
import { getClient } from "@/server/clients";
import { PageHeader } from "@/components/ui";
import { EquipmentForm } from "@/components/terrain/equipment-form";

export const metadata: Metadata = { title: "Modifier l'équipement" };

export default async function EditEquipmentPage({ params }: PageProps<"/parc/[id]/modifier">) {
  const session = await requirePermission("parc.modifier");
  const ctx = toCtx(session);
  const { id } = await params;
  const { equipment: e, client } = await loadOr404(id, () => getEquipment(ctx, id));
  const { sites } = await getClient(ctx, client.id);
  return (
    <div className="lg:max-w-3xl">
      <PageHeader title="Modifier l'équipement" back={`/parc/${e.id}`} />
      <EquipmentForm
        mode="update"
        sites={sites.map((s) => ({ id: s.id, label: s.label, city: s.city }))}
        initial={{
          id: e.id,
          client: { id: client.id, name: client.displayName, city: client.city },
          siteId: e.siteId ?? "",
          kind: e.kind,
          brand: e.brand ?? "",
          model: e.model ?? "",
          serial: e.serial ?? "",
          location: e.location ?? "",
          powerKw: e.powerKw ?? "",
          refrigerant: e.refrigerant ?? "",
          customGwp: e.customGwp != null ? String(e.customGwp).replace(".", ",") : "",
          charge: gramsToInput(e.chargeGrams),
          hermeticallySealed: e.hermeticallySealed,
          leakDetection: e.leakDetection,
          installedOn: e.installedOn ?? "",
          warrantyUntil: e.warrantyUntil ?? "",
          notes: e.notes ?? "",
        }}
      />
    </div>
  );
}
