import Link from "@/components/link";
import type { Progress, ProgressStep } from "@/lib/onboarding";
import { hideOnboardingAction } from "@/app/(app)/premiers-pas/actions";
import { Icon, buttonStyles, cx } from "../ui";
import { SubmitButton } from "../submit-button";

export function ProgressBar({ done, total }: { done: number; total: number }) {
  return (
    <div
      className="h-2.5 overflow-hidden rounded-full bg-slate-200"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      aria-label={`${done} étapes faites sur ${total}`}
    >
      <div className="h-full rounded-full bg-emerald-500 transition-[width]" style={{ width: `${Math.round((done / total) * 100)}%` }} />
    </div>
  );
}

function StepNumber({ step, index }: { step: ProgressStep; index: number }) {
  return step.done ? (
    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white" aria-label="Fait">
      <Icon name="check" className="size-4" />
    </span>
  ) : (
    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white text-sm font-bold text-slate-600 ring-1 ring-slate-300">{index + 1}</span>
  );
}

/** Carte du tableau de bord : la prochaine étape en grand, les deux suivantes, et l'avancement. */
export function OnboardingCard({ progress }: { progress: Progress }) {
  const next = progress.next!;
  const nextIndex = progress.steps.findIndex((s) => s.key === next.key);
  const after = progress.steps.slice(nextIndex + 1).filter((s) => !s.done).slice(0, 2);
  return (
    <section className="mb-4 glass rounded-2xl bg-white p-4 shadow-sm ring-1 ring-brand-100 lg:p-5" aria-labelledby="premiers-pas-title" data-onboarding>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="premiers-pas-title" className="text-lg font-bold">
          Premiers pas
        </h2>
        <p className="text-sm font-bold tabular-nums text-slate-600">
          {progress.done} sur {progress.total}
        </p>
      </div>
      <div className="mt-2">
        <ProgressBar done={progress.done} total={progress.total} />
      </div>

      <div className="mt-4 rounded-xl bg-brand-50 p-4 ring-1 ring-brand-100">
        <div className="flex items-start gap-3">
          <StepNumber step={next} index={nextIndex} />
          <div className="min-w-0 flex-1">
            <p className="font-bold">{next.title}</p>
            <p className="mt-0.5 text-sm text-slate-700">{next.why}</p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
              <Link href={next.action.href} className={cx(buttonStyles.primary, "w-full sm:w-auto")}>
                {next.action.label}
              </Link>
              {next.alt && (
                <Link href={next.alt.href} className="flex min-h-11 items-center justify-center px-2 text-sm font-bold text-brand-700 sm:justify-start">
                  {next.alt.label}
                </Link>
              )}
            </div>
          </div>
        </div>
      </div>

      {after.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-100">
          {after.map((s) => (
            <li key={s.key}>
              <Link href={s.action.href} className="flex min-h-12 items-center gap-3 px-1 py-2">
                <StepNumber step={s} index={progress.steps.indexOf(s)} />
                <span className="min-w-0 flex-1 font-medium">{s.title}</span>
                <span className="shrink-0 text-xs text-slate-500">{s.minutes} min</span>
                <Icon name="chevron" className="size-4 shrink-0 text-slate-400" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
        <Link href="/premiers-pas" className="flex min-h-11 items-center px-1 text-sm font-bold text-brand-700">
          Voir les {progress.total} étapes
        </Link>
        <form action={hideOnboardingAction}>
          <SubmitButton variant="ghost" className="min-h-11 px-3 text-sm text-slate-500">
            Masquer
          </SubmitButton>
        </form>
      </div>
    </section>
  );
}
