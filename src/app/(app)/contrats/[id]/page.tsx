import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission, toCtx } from "@/lib/session";
import { can } from "@/lib/permissions";
import { loadOr404 } from "@/lib/page-helpers";
import { euros } from "@/lib/catalog";
import { formatDate, formatIsoDate } from "@/lib/dates";
import { equipmentKindLabel } from "@/lib/fluids";
import { formatRate } from "@/lib/tax";
import { displayStatus, type DocKind } from "@/lib/documents";
import { getContract } from "@/server/contracts";
import { ButtonLink, Card, Icon, PageHeader, SectionTitle, buttonStyles, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { DocStatusBadge } from "@/components/documents/doc-status";
import { InterventionStatusBadge } from "@/components/terrain/badges";
import { prepareContractInvoiceAction, terminateContractAction } from "../actions";

export async function generateMetadata({ params }: PageProps<"/contrats/[id]">): Promise<Metadata> {
  const session = await requirePermission("contrats.gerer");
  const { id } = await params;
  const d = await loadOr404(id, () => getContract(toCtx(session), id));
  return { title: `Contrat ${d.client.displayName}` };
}

const EVERY: Record<number, string> = { 12: "tous les ans", 6: "tous les 6 mois", 4: "tous les 4 mois", 3: "tous les 3 mois", 1: "tous les mois" };

export default async function ContractPage({ params }: PageProps<"/contrats/[id]">) {
  const session = await requirePermission("contrats.gerer");
  const { id } = await params;
  const d = await loadOr404(id, () => getContract(toCtx(session), id));
  const c = d.contract;
  const active = c.status === "actif";
  const tz = session.orgTimezone;
  const canPlan = can(session, "planning.tous") || can(session, "interventions.realiser");
  const canInvoice = can(session, "factures.emettre");
  const invoiceDue = active && c.billing === "periodique" && !!c.nextInvoiceOn && c.nextInvoiceOn <= d.today;

  return (
    <>
      <PageHeader
        back="/contrats"
        title={c.title}
        subtitle={
          <>
            <Link href={`/clients/${d.client.id}`} className="font-medium text-brand-700 hover:underline">
              {d.client.displayName}
            </Link>
            {d.site ? `, ${d.site.label} (${d.site.city})` : ""}
            {!active && <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-xs font-bold text-slate-700">Terminé le {formatIsoDate(c.terminatedOn, "medium")}</span>}
          </>
        }
        action={
          active && (
            <Link href={`/contrats/${c.id}/modifier`} aria-label="Modifier le contrat" className="grid size-11 shrink-0 place-items-center rounded-full text-brand-700 active:bg-brand-50">
              <Icon name="edit" />
            </Link>
          )
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:items-start">
        <div className="space-y-3">
          <Card>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[15px]">
              <dt className="text-slate-500">Visites</dt>
              <dd>{EVERY[c.visitEveryMonths] ?? `tous les ${c.visitEveryMonths} mois`}</dd>
              <dt className="text-slate-500">Prochaine visite</dt>
              <dd className={cx(active && c.nextVisitOn && c.nextVisitOn < d.today && "font-bold text-red-700")}>{c.nextVisitOn ? formatIsoDate(c.nextVisitOn) : "—"}</dd>
              {c.lastVisitOn && (
                <>
                  <dt className="text-slate-500">Dernière visite</dt>
                  <dd>{formatIsoDate(c.lastVisitOn)}</dd>
                </>
              )}
              <dt className="text-slate-500">Facturation</dt>
              <dd>
                {c.billing === "periodique" ? (
                  <>
                    {euros(c.priceCents)} HT {EVERY[c.billEveryMonths] ?? `tous les ${c.billEveryMonths} mois`}
                    {d.taxRate && <span className="text-slate-500">, TVA {formatRate(d.taxRate.rateBp)}</span>}
                    {c.nextInvoiceOn && <span className="block text-sm text-slate-500">Prochaine facture le {formatIsoDate(c.nextInvoiceOn)}</span>}
                  </>
                ) : (
                  "non facturé"
                )}
              </dd>
              <dt className="text-slate-500">Période</dt>
              <dd>
                depuis le {formatIsoDate(c.startOn)}
                {d.endOnEffective && <span className="block text-sm text-slate-500">jusqu&apos;au {formatIsoDate(d.endOnEffective)}{c.tacitRenewal ? ", tacite reconduction" : ", sans reconduction"}</span>}
                {!d.endOnEffective && c.tacitRenewal && <span className="block text-sm text-slate-500">tacite reconduction</span>}
              </dd>
            </dl>
            {c.notes && <p className="mt-3 whitespace-pre-wrap border-t border-slate-100 pt-3 text-sm text-slate-700">{c.notes}</p>}
          </Card>

          {active && (
            <div className="flex flex-col gap-2">
              {canPlan &&
                (d.plannedVisit ? (
                  <ButtonLink href={`/interventions/${d.plannedVisit.id}`} variant="secondary">
                    <Icon name="calendar" /> Visite planifiée {d.plannedVisit.scheduledStart ? `le ${formatDate(d.plannedVisit.scheduledStart, tz)}` : "(sans date)"}
                  </ButtonLink>
                ) : (
                  <ButtonLink href={`/interventions/nouvelle?contrat=${c.id}`}>
                    <Icon name="calendar" /> Planifier la visite
                  </ButtonLink>
                ))}
              {c.billing === "periodique" && canInvoice && (
                <form action={prepareContractInvoiceAction}>
                  <input type="hidden" name="id" value={c.id} />
                  <SubmitButton variant={invoiceDue ? "primary" : "secondary"} className="w-full" pendingLabel="Préparation…">
                    <Icon name="receipt" /> Préparer la facture {c.nextInvoiceOn ? `du ${formatIsoDate(c.nextInvoiceOn, "medium")}` : ""}
                  </SubmitButton>
                </form>
              )}
              <form action={terminateContractAction}>
                <input type="hidden" name="id" value={c.id} />
                <SubmitButton variant="ghost" className="w-full justify-start text-red-700" confirm="Mettre fin à ce contrat ? Plus aucune visite ni facture ne sera proposée.">
                  <Icon name="ban" /> Mettre fin au contrat
                </SubmitButton>
              </form>
            </div>
          )}

          <SectionTitle>Appareils couverts</SectionTitle>
          {d.equipments.length === 0 ? (
            <Card className="text-sm text-slate-500">Aucun appareil rattaché.</Card>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
              {d.equipments.map((e) => (
                <li key={e.id}>
                  <Link href={`/parc/${e.id}`} className="block px-4 py-3 hover:bg-slate-50">
                    <span className="block font-medium">{[e.brand, e.model].filter(Boolean).join(" ") || equipmentKindLabel(e.kind)}</span>
                    <span className="block text-sm text-slate-500">{[e.location, e.serial && `N° ${e.serial}`, e.status === "hors_service" && "hors service"].filter(Boolean).join(", ") || equipmentKindLabel(e.kind)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="lg:-mt-6">
          <SectionTitle>Visites</SectionTitle>
          {d.visits.length === 0 ? (
            <Card className="text-sm text-slate-500">Aucune visite pour l&apos;instant.</Card>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
              {d.visits.map((v) => (
                <li key={v.id}>
                  <Link href={`/interventions/${v.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{v.number ?? v.title}</span>
                      <span className="block text-sm text-slate-500">{v.finishedAt ? `Faite le ${formatDate(v.finishedAt, tz)}` : v.scheduledStart ? `Prévue le ${formatDate(v.scheduledStart, tz)}` : "Sans date"}</span>
                    </span>
                    <InterventionStatusBadge status={v.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {c.billing === "periodique" && (
            <>
              <SectionTitle>Factures du contrat</SectionTitle>
              {d.invoices.length === 0 ? (
                <Card className="text-sm text-slate-500">Aucune facture préparée.</Card>
              ) : (
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
                  {d.invoices.map((i) => (
                    <li key={i.id}>
                      <Link href={`/documents/${i.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{i.number ?? "Brouillon à relire et valider"}</span>
                          <DocStatusBadge status={displayStatus({ ...i, type: i.type as DocKind }, d.today)} />
                        </span>
                        <span className="font-bold tabular-nums">{euros(i.totalTtcCents)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          <p className={cx("mt-4 text-xs text-slate-500")}>
            Les factures sont préparées en brouillon avec la période couverte : rien n&apos;est émis sans votre validation.{" "}
            <Link href="/relances" className={cx(buttonStyles.ghost, "inline min-h-0 p-0 text-xs")}>
              Voir les relances
            </Link>
          </p>
        </div>
      </div>
    </>
  );
}
