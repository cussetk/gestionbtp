import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { getTemplates } from "@/server/prospects";
import { TemplateForm } from "@/components/admin/prospect-forms";
import { Panel } from "@/components/admin/admin-ui";
import { Icon } from "@/components/ui";

export const metadata: Metadata = { title: "Messages" };

export default async function ProspectionTemplates() {
  await requireAdmin("prospection");
  const templates = await getTemplates();
  return (
    <>
      <p className="mb-4 rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-700">
        Ces messages s&apos;ouvrent pré-remplis dans WhatsApp ou votre messagerie depuis la fiche d&apos;un prospect. Mots remplacés automatiquement : <b>{"{contact}"}</b> (prénom), <b>{"{entreprise}"}</b>, <b>{"{commune}"}</b>, <b>{"{lien}"}</b> (page d&apos;inscription à l&apos;essai gratuit).
      </p>
      <div className="grid gap-4 xl:grid-cols-2">
        {templates.map((t) => (
          <Panel
            key={t.key}
            title={
              <span className="flex items-center gap-2">
                <Icon name={t.channel === "whatsapp" ? "whatsapp" : "mail"} className="size-4 text-slate-500" />
                {t.label}
              </span>
            }
          >
            <TemplateForm t={t} />
          </Panel>
        ))}
      </div>
    </>
  );
}
