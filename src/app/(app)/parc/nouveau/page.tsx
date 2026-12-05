import type { Metadata } from "next";
import { requirePermission, toCtx } from "@/lib/session";
import { getClient, NotFoundError } from "@/server/clients";
import { PageHeader } from "@/components/ui";
import { EquipmentForm } from "@/components/terrain/equipment-form";

export const metadata: Metadata = { title: "Nouvel équipement" };

export default async function NewEquipmentPage({ searchParams }: PageProps<"/parc/nouveau">) {
  const session = await requirePermission("parc.modifier");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const clientId = one(sp.client);
  let client: { id: string; name: string; city: string | null } | null = null;
  let sites: { id: string; label: string; city: string }[] = [];
  if (/^[0-9a-f-]{36}$/i.test(clientId)) {
    try {
      const r = await getClient(toCtx(session), clientId);
      client = { id: r.client.id, name: r.client.displayName, city: r.client.city };
      sites = r.sites.map((s) => ({ id: s.id, label: s.label, city: s.city }));
    } catch (err) {
      if (!(err instanceof NotFoundError)) throw err;
    }
  }
  const site = one(sp.site);
  return (
    <div className="lg:max-w-3xl">
      <PageHeader title="Nouvel équipement" back={client ? `/clients/${client.id}` : "/parc"} />
      <EquipmentForm
        mode="create"
        sites={sites}
        initial={{
          id: crypto.randomUUID(),
          client,
          siteId: sites.some((s) => s.id === site) ? site : (sites[0]?.id ?? ""),
          kind: "split_mural",
          brand: "",
          model: "",
          serial: "",
          location: "",
          powerKw: "",
          refrigerant: "R32",
          customGwp: "",
          charge: "",
          hermeticallySealed: false,
          leakDetection: false,
          installedOn: "",
          warrantyUntil: "",
          notes: "",
        }}
      />
    </div>
  );
}
