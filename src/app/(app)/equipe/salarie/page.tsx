import type { Metadata } from "next";
import { requirePermission } from "@/lib/session";
import { localDate } from "@/lib/dates";
import { PageHeader } from "@/components/ui";
import { EmployeeCreateForm } from "@/components/hr/employee-forms";

export const metadata: Metadata = { title: "Ajouter un salarié" };

export default async function NewEmployeePage() {
  const session = await requirePermission("equipe.gerer");
  return (
    <div className="lg:max-w-3xl">
      <PageHeader title="Ajouter un salarié" subtitle="Avec ou sans accès au logiciel : il apparaît dans l'équipe, le planning et le registre du personnel." back="/equipe" />
      <EmployeeCreateForm grantable={session.permissions} orgName={session.orgName} today={localDate(session.orgTimezone)} />
    </div>
  );
}
