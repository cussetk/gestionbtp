import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireActiveSession, toCtx } from "@/lib/session";
import { availableTiles, hasDashboard } from "@/lib/dashboard";
import { formatIsoDate, localDate } from "@/lib/dates";
import { getLayout } from "@/server/dashboard";
import { getOnboarding } from "@/server/onboarding";
import { OnboardingCard } from "@/components/onboarding/onboarding-card";
import { Icon, PageHeader } from "@/components/ui";
import Link from "@/components/link";
import { DashboardBoard } from "@/components/dashboard/board";
import { Tile, TileSkeleton } from "@/components/dashboard/tiles";
import { HrAlerts } from "@/components/dashboard/hr-alerts";

export const metadata: Metadata = { title: "Tableau de bord" };

export default async function DashboardPage() {
  const session = await requireActiveSession();
  if (!hasDashboard(session.permissions)) redirect("/planning");
  const ctx = toCtx(session);
  const [visible, onboarding] = await Promise.all([getLayout(ctx), getOnboarding(ctx)]);
  const available = availableTiles(session.permissions).map((t) => ({ key: t.key, label: t.label, hint: t.hint, wide: !!t.wide }));
  const nodes = Object.fromEntries(
    visible.map((key) => [
      key,
      <Suspense key={key} fallback={<TileSkeleton tile={key} />}>
        <Tile tile={key} ctx={ctx} tz={session.orgTimezone} />
      </Suspense>,
    ]),
  );
  const firstName = session.fullName.split(" ")[0];
  return (
    <>
      <PageHeader
        title={`Bonjour ${firstName}`}
        subtitle={`${formatIsoDate(localDate(session.orgTimezone))}, ${session.orgName}`}
        action={
          session.role === "proprietaire" ? (
            <Link href="/trophees" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-amber-800 hover:bg-amber-50" data-testid="trophies-link">
              <Icon name="trophy" className="size-5" /> Mes trophées
            </Link>
          ) : undefined
        }
      />
      {onboarding && !onboarding.hidden && !onboarding.progress.complete && <OnboardingCard progress={onboarding.progress} />}
      <Suspense fallback={null}>
        <HrAlerts ctx={ctx} />
      </Suspense>
      <DashboardBoard available={available} visible={visible} nodes={nodes} />
    </>
  );
}
