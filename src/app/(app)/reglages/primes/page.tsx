import type { Metadata } from "next";
import { requirePermission, toCtx } from "@/lib/session";
import { listPrimeTypes } from "@/server/primes";
import { centsToInput } from "@/lib/catalog";
import { formatEuros } from "@/lib/company";
import { formatRate } from "@/lib/tax";
import { PageHeader, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { LegalNote, SettingsBlock } from "@/components/settings-ui";
import { PrimeTypeForm, type PrimeFormInitial } from "@/components/settings/prime-forms";
import { primeTypeCommandAction } from "../actions";

export const metadata: Metadata = { title: "Primes et aides" };

export default async function PrimesSettingsPage() {
  const ctx = toCtx(await requirePermission("reglages.gerer"));
  const rows = await listPrimeTypes(ctx);
  const active = rows.filter((r) => r.active);
  const archived = rows.filter((r) => !r.active);
  const initial = (r: (typeof rows)[number]): PrimeFormInitial => ({
    id: r.id,
    name: r.name,
    label: r.label,
    payer: r.payer ?? "",
    amountMode: r.defaultAmountCents != null ? "fixe" : r.defaultPercentBp != null ? "pourcentage" : "libre",
    amount: r.defaultAmountCents != null ? centsToInput(r.defaultAmountCents) : "",
    percent: r.defaultPercentBp != null ? String(r.defaultPercentBp / 100).replace(".", ",") : "",
    treatment: r.treatment,
    paymentDelayDays: String(r.paymentDelayDays),
    mentions: r.mentions ?? "",
  });

  return (
    <div className="space-y-4 lg:max-w-3xl">
      <PageHeader title="Primes et aides" subtitle="Proposées dans le menu « Ajouter une option » en fin de devis" back="/reglages" />

      <LegalNote>
        Pour les CEE, l&apos;accord avec l&apos;organisme (ou le délégataire) doit être signé avant le devis, sinon le dossier est refusé. Reprenez ici les mentions
        exactes que votre partenaire vous demande d&apos;imprimer.
      </LegalNote>

      <SettingsBlock title="Vos primes" description={active.length ? "Touchez une prime pour la modifier." : "Aucune prime enregistrée pour l'instant."}>
        <ul className="space-y-3">
          {active.map((r) => (
            <li key={r.id}>
              <details className="group rounded-xl ring-1 ring-slate-200">
                <summary className="flex min-h-14 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold">{r.name}</span>
                    <span className="block text-sm text-slate-500">
                      {r.label}
                      {r.payer ? `, versée par ${r.payer}` : ""}
                    </span>
                  </span>
                  <span className="text-sm font-bold tabular-nums">
                    {r.defaultAmountCents != null ? formatEuros(r.defaultAmountCents) : r.defaultPercentBp != null ? formatRate(r.defaultPercentBp) : "Montant libre"}
                  </span>
                  <span className={cx("rounded-full px-2 py-0.5 text-xs font-bold", r.treatment === "avancee" ? "bg-violet-50 text-violet-800" : "bg-slate-100 text-slate-700")}>
                    {r.treatment === "avancee" ? `Avancée, versée sous ${r.paymentDelayDays} j` : "Perçue par le client"}
                  </span>
                </summary>
                <div className="space-y-3 border-t border-slate-100 p-3">
                  <PrimeTypeForm initial={initial(r)} submitLabel="Enregistrer les modifications" />
                  <form action={primeTypeCommandAction}>
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="command" value="archive" />
                    <SubmitButton variant="ghost" pendingLabel="…" className="min-h-10 px-3 text-sm">
                      Archiver cette prime
                    </SubmitButton>
                  </form>
                </div>
              </details>
            </li>
          ))}
        </ul>
      </SettingsBlock>

      <SettingsBlock title="Enregistrer une prime" description="Elle sera proposée dans vos devis et factures.">
        <PrimeTypeForm submitLabel="Enregistrer la prime" />
      </SettingsBlock>

      {archived.length > 0 && (
        <SettingsBlock title="Primes archivées" description="Elles ne sont plus proposées ; les documents qui les utilisent restent inchangés.">
          <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
            {archived.map((r) => (
              <li key={r.id} className="flex items-center gap-3 p-3">
                <span className="min-w-0 flex-1 text-slate-600">{r.name}</span>
                <form action={primeTypeCommandAction}>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="command" value="activate" />
                  <SubmitButton variant="secondary" pendingLabel="…" className="min-h-10 px-3 text-sm">
                    Réactiver
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        </SettingsBlock>
      )}
    </div>
  );
}
