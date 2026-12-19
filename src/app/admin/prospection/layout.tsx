import { requireAdmin } from "@/lib/session";
import { ProspectionTabs } from "@/components/admin/prospection-tabs";

export default async function ProspectionLayout({ children }: LayoutProps<"/admin/prospection">) {
  await requireAdmin("prospection");
  return (
    <>
      <ProspectionTabs />
      {children}
    </>
  );
}
