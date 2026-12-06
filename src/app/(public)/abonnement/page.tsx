import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "@/components/link";
import { requireSession } from "@/lib/session";
import { formatIsoDate } from "@/lib/dates";
import { OFFER } from "@/lib/offer";
import { Icon } from "@/components/ui";
import { SignOutButton } from "@/components/sign-out-button";
import { SubmitButton } from "@/components/submit-button";
import { requestSubscriptionAction } from "../actions";

export const metadata: Metadata = { title: "Après l'essai" };

export default async function SubscriptionPage() {
  const session = await requireSession();
  const trial = session.trial;
  if (session.orgStatus !== "active" || (trial.kind !== "running" && trial.kind !== "expired")) redirect("/");
  const expired = trial.kind === "expired";
  const requested = session.subscribeRequestedAt;
  const price = OFFER.monthlyPriceHt;

  return (
    <div>
      <div className={`mx-auto mb-3 grid size-12 place-items-center rounded-full ${expired ? "bg-amber-50 text-amber-600" : "bg-brand-50 text-brand-700"}`}>
        <Icon name="clock" className="size-7" />
      </div>
      <h1 className="mb-2 text-center text-lg font-bold">{expired ? "Votre essai est terminé" : "Votre essai gratuit"}</h1>
      <p className="text-center text-sm text-slate-600">
        {expired ? (
          <>
            L&apos;essai de « {session.orgName} » s&apos;est terminé le {formatIsoDate(trial.endsOn, "long")}. Vos données sont conservées.
          </>
        ) : (
          <>
            {trial.daysLeft === 0
              ? "C'est le dernier jour de votre essai."
              : `Il reste ${trial.daysLeft} jour${trial.daysLeft > 1 ? "s" : ""} d'essai, jusqu'au ${formatIsoDate(trial.endsOn, "long")} inclus.`}
          </>
        )}
      </p>

      <div className="mt-5 rounded-2xl bg-slate-50 p-4 text-sm ring-1 ring-slate-200">
        <p className="font-bold">Continuer avec ClimTerrain</p>
        <p className="mt-1 text-slate-600">
          {price !== null && (
            <>
              {price.toLocaleString("fr-FR")} € HT par mois, {OFFER.priceNote}.{" "}
            </>
          )}
          Nous vous rappelons pour mettre en place l&apos;abonnement. Vous gardez tout ce que vous avez saisi.
        </p>
        {requested ? (
          <p className="mt-3 flex items-center gap-2 font-bold text-emerald-800">
            <Icon name="check" className="size-5 shrink-0" />
            Demande envoyée le {requested.toLocaleDateString("fr-FR", { timeZone: session.orgTimezone, day: "numeric", month: "long", year: "numeric" })} : nous
            vous rappelons.
          </p>
        ) : (
          <form action={requestSubscriptionAction} className="mt-3">
            <SubmitButton className="w-full" pendingLabel="Envoi…">
              Je veux continuer après l&apos;essai
            </SubmitButton>
          </form>
        )}
      </div>

      <div className="mt-6">
        {expired ? (
          <div className="inline-flex items-center gap-2 rounded-xl bg-brand-700 px-4 py-1 text-white">
            <span className="text-sm">Se déconnecter</span>
            <SignOutButton />
          </div>
        ) : (
          <Link href="/" className="font-bold text-brand-700 underline">
            Retour à l&apos;application
          </Link>
        )}
      </div>
    </div>
  );
}
