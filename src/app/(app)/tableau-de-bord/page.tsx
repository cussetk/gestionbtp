import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireActiveSession, toCtx } from "@/lib/session";
import { can } from "@/lib/permissions";
import { availableTiles, hasDashboard } from "@/lib/dashboard";
import { formatIsoDate, localDate } from "@/lib/dates";
import { getLayout } from "@/server/dashboard";
import { getOnboarding } from "@/server/onboarding";
import { OnboardingCard } from "@/components/onboarding/onboarding-card";
import { Icon, PageHeader } from "@/components/ui";
import Link from "@/components/link";
import { DashboardBoard } from "@/components/dashboard/board";
import { JobsPanel, MoneyBand, PanelSkeleton, ParcPanel, QuotesPanel, TeamPanel, TodayPanel, TodoPanel, YearChart, loadDay } from "@/components/dashboard/cockpit";

export const metadata: Metadata = { title: "Tableau de bord" };

/**
 * Tableau de bord (refonte v1) : trois questions dans l'ordre où le patron se les pose.
 * Que se passe-t-il aujourd'hui ? Qu'est-ce que je dois traiter ? Où en est l'argent ?
 * Chaque bloc suit les tuiles choisies dans « Personnaliser » (masquer, ordre des chiffres).
 */
export default async function DashboardPage({ searchParams }: PageProps<"/tableau-de-bord">) {
  const session = await requireActiveSession();
  if (!hasDashboard(session.permissions)) redirect("/planning");
  const ctx = toCtx(session);
  const tz = session.orgTimezone;
  const editing = (await searchParams).personnaliser === "1";
  const [visible, onboarding] = await Promise.all([getLayout(ctx), getOnboarding(ctx)]);
  const firstName = session.fullName.split(" ")[0];
  const header = (
    <PageHeader
      title={`Bonjour ${firstName}`}
      subtitle={`${formatIsoDate(localDate(tz))} · ${session.orgName}`}
      action={
        <div className="flex shrink-0 items-center gap-1">
          {session.role === "proprietaire" && (
            <Link href="/trophees" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-amber-50 px-3 text-sm font-bold text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100" data-testid="trophies-link">
              <Icon name="trophy" className="size-4" /> <span className="hidden sm:inline">Mes trophées</span>
            </Link>
          )}
          {!editing && (
            <Link href="/tableau-de-bord?personnaliser=1" className="hidden min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-bold text-slate-600 hover:bg-white md:inline-flex">
              <Icon name="grip" className="size-4" /> Personnaliser
            </Link>
          )}
        </div>
      }
    />
  );

  if (editing) {
    const available = availableTiles(session.permissions).map((t) => ({ key: t.key, label: t.label, hint: t.hint, wide: !!t.wide }));
    return (
      <>
        {header}
        <DashboardBoard available={available} visible={visible} />
      </>
    );
  }

  const shown = new Set(visible);
  const seesDay = shown.has("planning") && (can(ctx, "planning.tous") || can(ctx, "interventions.realiser"));
  const day = seesDay ? await loadDay(ctx, tz) : null;
  const chart = shown.has("ca_12_mois") && can(ctx, "factures.voir");
  const quotes = ["devis_a_valider", "devis_en_attente", "devis_a_facturer", "signature"].some((k) => shown.has(k as never)) && can(ctx, "devis.voir");
  return (
    <>
      {header}
      {onboarding && !onboarding.hidden && !onboarding.progress.complete && <OnboardingCard progress={onboarding.progress} />}
      <div className="grid items-start gap-3 md:gap-4 xl:grid-cols-[minmax(0,1fr)_24rem] 2xl:grid-cols-[minmax(0,1fr)_28rem] min-[2200px]:grid-cols-[minmax(0,1fr)_32rem]" data-testid="cockpit">
        {day && (
          <div className="min-w-0 xl:col-start-1 xl:row-start-1">
            <TodayPanel day={day} tz={tz} canPlan={can(ctx, "planning.tous")} />
          </div>
        )}
        <div className="min-w-0 xl:col-start-2 xl:row-span-3 xl:row-start-1 xl:self-stretch">
          <Suspense fallback={<PanelSkeleton title="À traiter" rows={6} className="h-full" />}>
            <TodoPanel ctx={ctx} tz={tz} visible={shown} />
          </Suspense>
        </div>
        <div className="min-w-0 xl:col-start-1">
          <Suspense fallback={<PanelSkeleton title="L'argent" rows={1} />}>
            <MoneyBand ctx={ctx} order={visible} />
          </Suspense>
        </div>
        {(chart || quotes) && (
          <div className="grid min-w-0 gap-3 md:gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(19rem,1fr)] xl:col-start-1">
            {chart && (
              <Suspense fallback={<PanelSkeleton title="Facturé HT, mois par mois" rows={4} />}>
                <YearChart ctx={ctx} />
              </Suspense>
            )}
            {quotes && (
              <Suspense fallback={<PanelSkeleton title="Devis en cours" rows={3} />}>
                <QuotesPanel ctx={ctx} order={visible} />
              </Suspense>
            )}
          </div>
        )}
      </div>
      <div className="mt-3 grid gap-3 md:mt-4 md:grid-cols-2 md:gap-4 2xl:grid-cols-3">
        {shown.has("chantiers") && can(ctx, "chantiers.rentabilite") && (
          <Suspense fallback={<PanelSkeleton title="Chantiers en cours" />}>
            <JobsPanel ctx={ctx} />
          </Suspense>
        )}
        <Suspense fallback={<PanelSkeleton title="Parc et contrats" />}>
          <ParcPanel ctx={ctx} order={visible} />
        </Suspense>
        {day && can(ctx, "planning.tous") && (
          <Suspense fallback={<PanelSkeleton title="Équipe cette semaine" />}>
            <TeamPanel ctx={ctx} day={day} />
          </Suspense>
        )}
      </div>
    </>
  );
}
