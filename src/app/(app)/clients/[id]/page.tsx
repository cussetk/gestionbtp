import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { can } from "@/lib/permissions";
import { getClient } from "@/server/clients";
import { loadOr404, mapsUrl } from "@/lib/page-helpers";
import { formatPhone } from "@/lib/text";
import {
  ActionRow,
  ButtonLink,
  Card,
  EmptyState,
  Icon,
  PageHeader,
  SectionTitle,
} from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { DocStatusBadge } from "@/components/documents/doc-status";
import { listDocuments } from "@/server/documents";
import { DOC_LABELS, type DocKind } from "@/lib/documents";
import { euros } from "@/lib/catalog";
import { listEquipments } from "@/server/equipments";
import { listContracts } from "@/server/contracts";
import { formatIsoDate } from "@/lib/dates";
import { interventionsFor } from "@/server/interventions";
import { EquipmentSection, InterventionSection } from "@/components/terrain/sections";
import { archiveClientAction } from "../actions";

export async function generateMetadata({
  params,
}: PageProps<"/clients/[id]">): Promise<Metadata> {
  const session = await requirePermission("clients.voir");
  const { id } = await params;
  const { client } = await loadOr404(id, () => getClient(toCtx(session), id));
  return { title: client.displayName };
}

export default async function ClientPage({
  params,
}: PageProps<"/clients/[id]">) {
  const session = await requirePermission("clients.voir");
  const { id } = await params;
  const { client, sites } = await loadOr404(id, () =>
    getClient(toCtx(session), id),
  );
  const canEdit = can(session, "clients.modifier");
  const canQuotes = can(session, "devis.voir");
  const canInvoices = can(session, "factures.voir");
  const ctx = toCtx(session);
  const [quotes, invoices] = await Promise.all([
    canQuotes ? listDocuments(ctx, { family: "devis", clientId: client.id, limit: 50 }) : null,
    canInvoices ? listDocuments(ctx, { family: "factures", clientId: client.id, limit: 50 }) : null,
  ]);
  const docs = [...(quotes?.rows ?? []), ...(invoices?.rows ?? [])].sort((a, b) => +b.createdAt - +a.createdAt);
  const canPlan = can(session, "planning.tous") || can(session, "interventions.realiser");
  const canContracts = can(session, "contrats.gerer");
  const [parc, interventions, contracts] = await Promise.all([
    listEquipments(ctx, { clientId: client.id }),
    interventionsFor(ctx, { clientId: client.id }),
    canContracts ? listContracts(ctx, { clientId: client.id }) : Promise.resolve(null),
  ]);
  const billing = [
    client.addressLine1,
    client.addressLine2,
    [client.postalCode, client.city].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join(", ");
  const contact =
    client.type === "professionnel"
      ? [client.firstName, client.lastName].filter(Boolean).join(" ")
      : null;

  return (
    <>
      <PageHeader
        back="/clients"
        title={client.displayName}
        subtitle={
          client.type === "professionnel"
            ? `Professionnel${client.siret ? `, SIRET ${client.siret}` : ""}`
            : "Particulier"
        }
        action={
          canEdit && (
            <Link
              href={`/clients/${client.id}/modifier`}
              aria-label="Modifier le client"
              className="grid size-11 shrink-0 place-items-center rounded-full text-brand-700 active:bg-brand-50 lg:hidden"
            >
              <Icon name="edit" />
            </Link>
          )
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:items-start">
        <div>
          <Card className="space-y-1">
            {contact && (
              <p className="pb-1 text-sm text-slate-500">Contact : {contact}</p>
            )}
            {client.phone && (
              <ActionRow
                href={`tel:${client.phone}`}
                icon="phone"
                hint="Appeler"
              >
                {formatPhone(client.phone)}
              </ActionRow>
            )}
            {client.phone2 && (
              <ActionRow
                href={`tel:${client.phone2}`}
                icon="phone"
                hint="Autre numéro"
              >
                {formatPhone(client.phone2)}
              </ActionRow>
            )}
            {client.email && (
              <ActionRow
                href={`mailto:${client.email}`}
                icon="mail"
                hint="Écrire"
              >
                {client.email}
              </ActionRow>
            )}
            {billing && (
              <p className="pt-2 text-sm text-slate-600">
                Facturation : {billing}
              </p>
            )}
            {!client.phone && !client.email && !billing && (
              <p className="text-sm text-slate-500">Aucune coordonnée.</p>
            )}
          </Card>

          {client.notes && (
            <Card className="mt-3">
              <p className="mb-1 text-sm font-bold text-slate-500">
                Notes internes
              </p>
              <p className="whitespace-pre-wrap text-sm">{client.notes}</p>
            </Card>
          )}

          <div className="mt-6 hidden flex-col gap-2 lg:flex">
            {canEdit && (
              <ButtonLink
                href={`/clients/${client.id}/modifier`}
                variant="secondary"
              >
                <Icon name="edit" /> Modifier le client
              </ButtonLink>
            )}
          </div>
        </div>

        <div className="lg:-mt-6">
          <SectionTitle
            action={
              canEdit && (
                <Link
                  href={`/clients/${client.id}/sites/nouveau`}
                  className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-brand-700"
                >
                  <Icon name="plus" className="size-4" /> Ajouter un site
                </Link>
              )
            }
          >
            Sites d&apos;intervention ({sites.length})
          </SectionTitle>
          {sites.length === 0 ? (
            <EmptyState title="Aucun site">
              Ajoutez l&apos;adresse où se trouvent les équipements.
            </EmptyState>
          ) : (
            <ul className="space-y-2">
              {sites.map((s) => (
                <li
                  key={s.id}
                  className="flex items-stretch overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-line"
                >
                  <Link
                    href={`/sites/${s.id}`}
                    className="min-w-0 flex-1 px-4 py-3 active:bg-slate-50"
                  >
                    <span className="block font-bold">{s.label}</span>
                    <span className="block text-sm text-slate-500">
                      {s.addressLine1}, {s.postalCode} {s.city}
                    </span>
                    {s.accessNotes && (
                      <span className="mt-1 block truncate text-xs text-amber-700">
                        Accès : {s.accessNotes}
                      </span>
                    )}
                  </Link>
                  <a
                    href={mapsUrl(s)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Itinéraire vers ${s.label}`}
                    className="grid w-14 shrink-0 place-items-center border-l border-slate-100 text-brand-700 active:bg-brand-50"
                  >
                    <Icon name="pin" />
                  </a>
                </li>
              ))}
            </ul>
          )}

          <EquipmentSection
            rows={parc.rows}
            today={parc.today}
            newHref={can(session, "parc.modifier") ? `/parc/nouveau?client=${client.id}` : null}
            labelsHref={`/etiquettes?client=${client.id}`}
          />

          {contracts && (
            <>
              <SectionTitle
                action={
                  <Link href={`/contrats/nouveau?client=${client.id}`} className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-brand-700">
                    <Icon name="plus" className="size-4" /> Contrat
                  </Link>
                }
              >
                Contrats d&apos;entretien
              </SectionTitle>
              {contracts.rows.length === 0 ? (
                <Card className="text-sm text-slate-500">Aucun contrat d&apos;entretien.</Card>
              ) : (
                <ul className="divide-y divide-line overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-line">
                  {contracts.rows.map((k) => (
                    <li key={k.id}>
                      <Link href={`/contrats/${k.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 active:bg-slate-50">
                        <Icon name="clock" className="size-5 shrink-0 text-slate-400" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{k.title}</span>
                          <span className="block text-xs text-slate-500">{k.status === "termine" ? "Terminé" : k.nextVisitOn ? `Prochaine visite : ${formatIsoDate(k.nextVisitOn, "medium")}` : "Actif"}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {canPlan && <InterventionSection rows={interventions} tz={session.orgTimezone} newHref={`/interventions/nouvelle?client=${client.id}`} />}

          {(canQuotes || canInvoices) && (
            <>
              <SectionTitle
                action={
                  can(session, "devis.modifier") && (
                    <Link href={`/devis/nouveau?client=${client.id}`} className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-brand-700">
                      <Icon name="plus" className="size-4" /> Nouveau devis
                    </Link>
                  )
                }
              >
                Devis et factures
              </SectionTitle>
              {docs.length === 0 ? (
                <Card className="text-sm text-slate-500">Aucun devis ni facture pour ce client.</Card>
              ) : (
                <ul className="divide-y divide-line overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-line">
                  {docs.slice(0, 12).map((d) => (
                    <li key={d.id}>
                      <Link href={`/documents/${d.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 active:bg-slate-50">
                        <Icon name={d.type === "devis" ? "doc" : "receipt"} className="size-5 shrink-0 text-slate-400" />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2 whitespace-nowrap">
                            <span className="font-medium">
                              {DOC_LABELS[d.type as DocKind].title} {d.number ?? "(brouillon)"}
                            </span>
                            <DocStatusBadge status={d.display} />
                          </span>
                          {d.subject && <span className="block truncate text-sm text-slate-500">{d.subject}</span>}
                        </span>
                        <span className="num shrink-0 whitespace-nowrap text-lg">{euros(d.totalTtcCents)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>

      <div className="mt-8 flex flex-col gap-2 lg:max-w-xs">
        {canEdit && (
          <ButtonLink
            href={`/clients/${client.id}/modifier`}
            variant="secondary"
            className="lg:hidden"
          >
            Modifier le client
          </ButtonLink>
        )}
        {can(session, "clients.archiver") && (
          <form action={archiveClientAction}>
            <input type="hidden" name="id" value={client.id} />
            <SubmitButton
              variant="danger"
              className="w-full"
              pendingLabel="Archivage…"
              confirm={`Archiver ${client.displayName} et ses sites ? Il n'apparaîtra plus dans vos listes.`}
            >
              <Icon name="archive" /> Archiver le client
            </SubmitButton>
          </form>
        )}
      </div>
    </>
  );
}
