import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { formatIsoDate, localDate } from "@/lib/dates";
import { MOVE_LABELS, QUALITY_LABELS, equipmentKindLabel, fluidLabel, formatKg } from "@/lib/fluids";
import { leakAlerts } from "@/server/equipments";
import { annualReport, fluidRegister, getFluidSettings, listCylinders } from "@/server/fluids";
import { supplierOptions } from "@/server/suppliers";
import { can } from "@/lib/permissions";
import { EmptyState, Icon, PageHeader, cx } from "@/components/ui";
import { LeakBadge } from "@/components/terrain/badges";
import { CylinderActions, FluidSettingsForm, NewCylinderButton } from "@/components/terrain/fluid-forms";

export const metadata: Metadata = { title: "Fluides frigorigènes" };

const VIEWS = [
  { key: "controles", label: "Contrôles" },
  { key: "bouteilles", label: "Bouteilles" },
  { key: "registre", label: "Registre" },
  { key: "bilan", label: "Bilan annuel" },
  { key: "reglages", label: "Réglages" },
] as const;

type Ctx = ReturnType<typeof toCtx>;

export default async function FluidsPage({ searchParams }: PageProps<"/fluides">) {
  const session = await requirePermission("fluides.registre");
  const ctx = toCtx(session);
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const view = VIEWS.find((v) => v.key === one(sp.vue))?.key ?? "controles";
  const today = localDate(session.orgTimezone);
  const thisYear = Number(today.slice(0, 4));
  const year = /^\d{4}$/.test(one(sp.annee)) ? Math.min(Math.max(Number(one(sp.annee)), 2015), thisYear) : thisYear;
  const settings = await getFluidSettings(ctx);
  const missing = [!settings.certificate && "n° d'attestation de capacité", !settings.detectorId && "détecteur de fuite"].filter(Boolean) as string[];

  return (
    <>
      <PageHeader title="Fluides frigorigènes" subtitle="Contrôles d'étanchéité, bouteilles, registre et bilan annuel" />
      {missing.length > 0 && view !== "reglages" && (
        <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950 ring-1 ring-amber-200">
          À compléter pour éditer les fiches d&apos;intervention : {missing.join(" et ")}.{" "}
          <Link href="/fluides?vue=reglages" className="font-bold underline">
            Réglages
          </Link>
        </p>
      )}
      <nav aria-label="Vues" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            href={v.key === "controles" ? "/fluides" : `/fluides?vue=${v.key}`}
            aria-current={v.key === view ? "page" : undefined}
            className={cx("flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-bold", v.key === view ? "bg-glacier-950 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200")}
          >
            {v.label}
          </Link>
        ))}
      </nav>
      {view === "controles" && (can(session, "clients.voir") ? <Controls ctx={ctx} /> : <EmptyState title="Accès au parc requis">Le droit « Voir les clients » est nécessaire.</EmptyState>)}
      {view === "bouteilles" && <Cylinders ctx={ctx} today={today} />}
      {view === "registre" && <Register ctx={ctx} year={year} thisYear={thisYear} />}
      {view === "bilan" && <Annual ctx={ctx} year={year} thisYear={thisYear} settings={settings} />}
      {view === "reglages" && (
        <FluidSettingsForm
          initial={{
            certificate: settings.certificate ?? "",
            body: settings.body ?? "",
            expiry: settings.expiry ?? "",
            detectorId: settings.detectorId ?? "",
            detectorCheckedOn: settings.detectorCheckedOn ?? "",
          }}
        />
      )}
    </>
  );
}

async function Controls({ ctx }: { ctx: Ctx }) {
  const { rows, today } = await leakAlerts(ctx);
  if (rows.length === 0) {
    return <EmptyState title="Aucun contrôle à prévoir dans le mois">Les appareils dont le contrôle d&apos;étanchéité arrive à échéance (ou en retard) s&apos;affichent ici.</EmptyState>;
  }
  return (
    <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
      {rows.map((e) => (
        <li key={e.id} className="flex min-h-16 items-center gap-3 px-4 py-3">
          <Link href={`/parc/${e.id}`} className="min-w-0 flex-1">
            <span className="block truncate font-bold">{e.clientName}</span>
            <span className="block truncate text-sm text-slate-500">
              {[[e.brand, e.model].filter(Boolean).join(" ") || equipmentKindLabel(e.kind), e.location, e.siteCity, `${fluidLabel(e.refrigerant)} ${formatKg(e.chargeGrams)}`].filter(Boolean).join(", ")}
            </span>
            <LeakBadge nextOn={e.nextLeakCheckOn} today={today} leakOpen={e.leakOpen} className="mt-1" />
          </Link>
          <Link
            href={`/interventions/nouvelle?client=${e.clientId}${e.siteId ? `&site=${e.siteId}` : ""}&equipement=${e.id}&type=controle_etancheite`}
            className="flex min-h-10 shrink-0 items-center gap-1 rounded-lg px-2 text-sm font-bold text-brand-700 hover:bg-brand-50"
          >
            <Icon name="calendar" className="size-4" /> Planifier
          </Link>
        </li>
      ))}
    </ul>
  );
}

async function Cylinders({ ctx, today }: { ctx: Ctx; today: string }) {
  const [rows, suppliers] = await Promise.all([
    listCylinders(ctx, { all: true }),
    can(ctx, "achats.gerer") || can(ctx, "prix.achat") ? supplierOptions(ctx) : Promise.resolve([]),
  ]);
  const active = rows.filter((r) => r.status === "en_service");
  const closed = rows.filter((r) => r.status !== "en_service");
  return (
    <>
      <div className="mb-4 flex justify-end">
        <NewCylinderButton suppliers={suppliers} today={today} />
      </div>
      {active.length === 0 ? (
        <EmptyState title="Aucune bouteille en service">Enregistrez vos bouteilles de fluide neuf et de récupération : les charges et récupérations des interventions s&apos;y imputent.</EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          {active.map((c) => (
            <li key={c.id} className="flex min-h-16 items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">
                  {c.identifier} <span className="font-normal text-slate-500">{fluidLabel(c.refrigerant)}</span>
                </span>
                <span className="block text-sm text-slate-500">
                  {c.kind === "neuve" ? "Fluide neuf" : "Récupération"}
                  {c.supplierName ? `, ${c.supplierName}` : ""}, reçue le {formatIsoDate(c.receivedOn, "medium")}
                </span>
                {c.capacityGrams ? (
                  <span className="mt-1 block h-1.5 w-full max-w-48 overflow-hidden rounded-full bg-slate-200" aria-hidden>
                    <span className={cx("block h-full", c.kind === "neuve" ? "bg-sky-500" : "bg-amber-500")} style={{ width: `${Math.max(0, Math.min(100, (c.contentGrams / c.capacityGrams) * 100))}%` }} />
                  </span>
                ) : null}
              </span>
              <span className={cx("shrink-0 text-right font-bold tabular-nums", c.contentGrams < 0 && "text-red-700")}>{formatKg(c.contentGrams)}</span>
              <CylinderActions c={c} today={today} />
            </li>
          ))}
        </ul>
      )}
      {closed.length > 0 && (
        <details className="mt-4">
          <summary className="min-h-10 cursor-pointer py-2 text-sm font-bold text-slate-600">Bouteilles vides ou rendues ({closed.length})</summary>
          <ul className="mt-2 divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white ring-1 ring-slate-200">
            {closed.map((c) => (
              <li key={c.id} className="px-4 py-2 text-sm">
                <span className="font-bold">{c.identifier}</span> {fluidLabel(c.refrigerant)}, {c.status === "rendue" ? "rendue" : "vide"}
                {c.returnedOn ? ` le ${formatIsoDate(c.returnedOn, "medium")}` : ""}
                {c.returnReference ? ` (${c.returnReference})` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function YearNav({ view, year, thisYear }: { view: string; year: number; thisYear: number }) {
  return (
    <nav aria-label="Année" className="mb-4 flex flex-wrap gap-2">
      {[thisYear, thisYear - 1, thisYear - 2].map((y) => (
        <Link
          key={y}
          href={`/fluides?vue=${view}&annee=${y}`}
          aria-current={y === year ? "page" : undefined}
          className={cx("flex h-9 items-center rounded-full px-3 text-sm font-bold", y === year ? "bg-brand-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200")}
        >
          {y}
        </Link>
      ))}
    </nav>
  );
}

async function Register({ ctx, year, thisYear }: { ctx: Ctx; year: number; thisYear: number }) {
  const rows = await fluidRegister(ctx, { year });
  return (
    <>
      <YearNav view="registre" year={year} thisYear={thisYear} />
      {rows.length === 0 ? (
        <EmptyState title={`Aucun mouvement en ${year}`}>Achats de bouteilles, charges et récupérations des interventions s&apos;inscrivent ici automatiquement.</EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          {rows.map((m) => (
            <li key={m.id} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold">
                  {MOVE_LABELS[m.kind]} <span className="font-normal text-slate-500">{fluidLabel(m.refrigerant)}, {QUALITY_LABELS[m.quality].toLowerCase()}</span>
                </span>
                <span className="block text-xs text-slate-500">
                  {formatIsoDate(m.on, "medium")}
                  {m.cylinder ? `, bouteille ${m.cylinder}` : ""}
                  {m.equipmentBrand || m.equipmentModel ? `, ${[m.equipmentBrand, m.equipmentModel].filter(Boolean).join(" ")}` : ""}
                  {m.reference ? `, ${m.reference}` : ""}
                  {m.note ? `, ${m.note}` : ""}
                </span>
                {m.interventionId && (
                  <Link href={`/interventions/${m.interventionId}`} className="text-xs font-bold text-brand-700">
                    {m.interventionNumber}
                  </Link>
                )}
              </span>
              <span className={cx("shrink-0 font-bold tabular-nums", m.kind === "achat" || m.kind === "recuperation" || (m.kind === "pesee" && m.grams > 0) ? "text-emerald-700" : "text-red-700")}>
                {m.kind === "achat" || m.kind === "recuperation" || (m.kind === "pesee" && m.grams > 0) ? "+" : "−"}
                {formatKg(Math.abs(m.grams))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

async function Annual({ ctx, year, thisYear, settings }: { ctx: Ctx; year: number; thisYear: number; settings: { certificate: string | null; body: string | null } }) {
  const lines = await annualReport(ctx, year);
  const kg = (g: number) => (g / 1000).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <>
      <YearNav view="bilan" year={year} thisYear={thisYear} />
      <p className="mb-3 text-sm text-slate-600">
        Quantités en kg pour la déclaration annuelle à votre organisme agréé{settings.body ? ` (${settings.body})` : ""}, à faire avant le 31 janvier {year + 1}
        {settings.certificate ? `, attestation n° ${settings.certificate}` : ""}. Les stocks sont calculés d&apos;après les bouteilles enregistrées : vérifiez-les par une pesée.
      </p>
      {lines.length === 0 ? (
        <EmptyState title={`Rien à déclarer en ${year}`}>Aucun mouvement de fluide enregistré.</EmptyState>
      ) : (
        <div className="overflow-x-auto glass rounded-2xl bg-white ring-1 ring-slate-200">
          <table className="w-full min-w-[44rem] text-sm">
            <caption className="sr-only">Bilan des fluides {year}, en kilogrammes</caption>
            <thead className="bg-slate-50 text-left text-xs text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Fluide
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Stock 01/01 (vierge / déchet)
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Achats
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Chargé (vierge / recyclé / régénéré)
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Récupéré (traitement / réutilisation)
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Rendu au distributeur
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Stock 31/12 (vierge / déchet)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {lines.map((l) => (
                <tr key={l.refrigerant}>
                  <th scope="row" className="px-3 py-2 text-left font-bold">
                    {fluidLabel(l.refrigerant)}
                  </th>
                  <td className="px-3 py-2 text-right">
                    {kg(l.stockStart.vierge)} / {kg(l.stockStart.dechet)}
                  </td>
                  <td className="px-3 py-2 text-right">{kg(l.purchased)}</td>
                  <td className="px-3 py-2 text-right">
                    {kg(l.charged.vierge)} / {kg(l.charged.recycle)} / {kg(l.charged.regenere)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {kg(l.recovered.traitement)} / {kg(l.recovered.reutilisation)}
                  </td>
                  <td className="px-3 py-2 text-right">{kg(l.returned.vierge + l.returned.dechet)}</td>
                  <td className="px-3 py-2 text-right">
                    {kg(l.stockEnd.vierge)} / {kg(l.stockEnd.dechet)}
                    {l.adjustments !== 0 && <span className="block text-xs text-slate-500">dont pesées {l.adjustments > 0 ? "+" : ""}{kg(l.adjustments)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
