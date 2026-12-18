import type { Metadata } from "next";
import { requirePermission } from "@/lib/session";
import { PageHeader } from "@/components/ui";
import { SubcontractorForm } from "@/components/subcontractor-form";

export const metadata: Metadata = { title: "Ajouter un sous-traitant" };

export default async function NewSubcontractorPage() {
  const session = await requirePermission("equipe.gerer");
  return (
    <div className="lg:max-w-3xl">
      <PageHeader title="Ajouter un sous-traitant" subtitle="Avec ou sans accès au logiciel : il apparaît dans le planning dans les deux cas." back="/equipe" />
      <SubcontractorForm grantable={session.permissions} orgName={session.orgName} />
    </div>
  );
}
