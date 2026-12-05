import type { Metadata } from "next";
import { requireActiveSession, toCtx } from "@/lib/session";
import { can, ForbiddenError } from "@/lib/permissions";
import { DOC_LABELS, type DocKind } from "@/lib/documents";
import { INTERVENTION_TYPES } from "@/lib/fluids";
import { getClient, NotFoundError } from "@/server/clients";
import { getDocument } from "@/server/documents";
import { equipmentOptions } from "@/server/equipments";
import { getContract } from "@/server/contracts";
import { teamOptions } from "@/server/members";
import { PageHeader } from "@/components/ui";
import { InterventionForm } from "@/components/terrain/intervention-form";

export const metadata: Metadata = { title: "Nouvelle intervention" };

const UUID = /^[0-9a-f-]{36}$/i;

export default async function NewInterventionPage({ searchParams }: PageProps<"/interventions/nouvelle">) {
  const session = await requireActiveSession();
  if (!can(session, "planning.tous") && !can(session, "interventions.realiser")) throw new ForbiddenError("interventions.realiser");
  const ctx = toCtx(session);
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  let clientId = UUID.test(one(sp.client)) ? one(sp.client) : "";
  let documentId = "";
  let documentLabel: string | null = null;
  let title = "";
  let siteFromDoc = "";
  if (UUID.test(one(sp.devis)) && (can(session, "devis.voir") || can(session, "factures.voir"))) {
    try {
      const { doc, client } = await getDocument(ctx, one(sp.devis));
      documentId = doc.id;
      documentLabel = `${DOC_LABELS[doc.type as DocKind].title} ${doc.number ?? ""}${doc.subject ? `, ${doc.subject}` : ""}`;
      clientId = client.id;
      title = doc.subject ?? "";
      siteFromDoc = doc.siteId ?? "";
    } catch (err) {
      if (!(err instanceof NotFoundError)) throw err;
    }
  }
  let contractId = "";
  let contractLabel: string | null = null;
  let contractEqs: string[] = [];
  if (UUID.test(one(sp.contrat)) && can(session, "contrats.gerer")) {
    try {
      const k = await getContract(ctx, one(sp.contrat));
      contractId = k.contract.id;
      contractLabel = k.contract.title;
      clientId = k.client.id;
      title = `Visite d'entretien : ${k.contract.title}`;
      siteFromDoc = k.contract.siteId ?? "";
      contractEqs = k.equipments.map((e) => e.id);
    } catch (err) {
      if (!(err instanceof NotFoundError)) throw err;
    }
  }
  let client: { id: string; name: string; city: string | null } | null = null;
  let sites: { id: string; label: string; city: string }[] = [];
  let equipments: Awaited<ReturnType<typeof equipmentOptions>> = [];
  if (clientId) {
    try {
      const r = await getClient(ctx, clientId);
      client = { id: r.client.id, name: r.client.displayName, city: r.client.city };
      sites = r.sites.map((s) => ({ id: s.id, label: s.label, city: s.city }));
      equipments = await equipmentOptions(ctx, clientId);
    } catch (err) {
      if (!(err instanceof NotFoundError)) throw err;
    }
  }
  const team = await teamOptions(session.orgId);
  const site = one(sp.site) || siteFromDoc;
  const eqParam = one(sp.equipement);
  const type = INTERVENTION_TYPES.find((t) => t.key === one(sp.type))?.key ?? (contractId ? "entretien" : documentId ? "installation" : eqParam ? "entretien" : "depannage");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(one(sp.date)) ? `${one(sp.date)}T08:00` : "";

  return (
    <div className="lg:max-w-3xl">
      <PageHeader title="Nouvelle intervention" back={client ? `/clients/${client.id}` : "/planning"} />
      <InterventionForm
        mode="create"
        sites={sites}
        equipments={equipments}
        team={team}
        canAssign={can(session, "planning.tous")}
        initial={{
          id: crypto.randomUUID(),
          client,
          siteId: sites.some((s) => s.id === site) ? site : (sites[0]?.id ?? ""),
          documentId,
          documentLabel,
          contractId,
          contractLabel,
          type,
          title,
          instructions: "",
          start: date,
          durationMinutes: type === "installation" ? 240 : 90,
          technicianIds: can(session, "interventions.realiser") ? [session.userId] : [],
          equipmentIds: contractId ? equipments.filter((e) => contractEqs.includes(e.id)).map((e) => e.id) : equipments.some((e) => e.id === eqParam) ? [eqParam] : [],
        }}
      />
    </div>
  );
}
