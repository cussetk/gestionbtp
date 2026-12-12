import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { formatIsoDate } from "@/lib/dates";
import { getOnboarding } from "@/server/onboarding";
import { Icon, PageHeader, buttonStyles, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { ProgressBar } from "@/components/onboarding/onboarding-card";
import { hideOnboardingAction, showOnboardingAction } from "./actions";

export const metadata: Metadata = { title: "Premiers pas" };

export default async function OnboardingPage() {
  const session = await requirePermission("reglages.gerer");
  const card = (await getOnboarding(toCtx(session)))!;
  const { progress } = card;
  return (
    <div className="lg:max-w-3xl">
      <PageHeader
        title="Premiers pas"
        subtitle="Les étapes pour bien démarrer, dans l'ordre. Elles se cochent toutes seules quand c'est fait."
        back="/tableau-de-bord"
      />
      <section className="glass rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 lg:p-5">
        <p className="mb-2 font-bold" role="status">
          {progress.complete ? "Tout est fait : bravo, ClimTerrain est en place." : `${progress.done} étapes faites sur ${progress.total}`}
        </p>
        <ProgressBar done={progress.done} total={progress.total} />
      </section>

      <ol className="mt-4 space-y-2">
        {progress.steps.map((s, i) => (
          <li key={s.key} className={cx("rounded-2xl p-4 ring-1", s.done ? "bg-slate-50 ring-slate-200" : s.key === progress.next?.key ? "bg-white ring-2 ring-brand-500" : "bg-white ring-slate-200/70")} data-step={s.key} data-done={s.done}>
            <div className="flex items-start gap-3">
              {s.done ? (
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
                  <Icon name="check" className="size-5" />
                </span>
              ) : (
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white font-bold text-slate-600 ring-1 ring-slate-300">{i + 1}</span>
              )}
              <div className="min-w-0 flex-1">
                <p className={cx("font-bold", s.done && "text-slate-600")}>{s.title}</p>
                <p className="mt-0.5 text-sm text-slate-600">
                  {s.done ? (s.doneAt ? `Fait le ${formatIsoDate(s.doneAt, "medium")}.` : "Fait.") : `${s.why} Environ ${s.minutes} min.`}
                </p>
                {!s.done && (
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Link href={s.action.href} className={cx(s.key === progress.next?.key ? buttonStyles.primary : buttonStyles.secondary, "w-full sm:w-auto")}>
                      {s.action.label}
                    </Link>
                    {s.alt && (
                      <Link href={s.alt.href} className="flex min-h-11 items-center justify-center px-2 text-sm font-bold text-brand-700 sm:justify-start">
                        {s.alt.label}
                      </Link>
                    )}
                  </div>
                )}
              </div>
            </div>
          </li>
        ))}
      </ol>

      <form action={card.hidden ? showOnboardingAction : hideOnboardingAction} className="mt-4">
        <SubmitButton variant="ghost" className="text-sm text-slate-600">
          {card.hidden ? "Réafficher sur le tableau de bord" : "Ne plus afficher sur le tableau de bord"}
        </SubmitButton>
      </form>
    </div>
  );
}
