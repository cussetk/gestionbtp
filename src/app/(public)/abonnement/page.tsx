import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { and, count, eq } from "drizzle-orm";
import Link from "@/components/link";
import { getDb } from "@/db";
import { memberships } from "@/db/schema";
import { requireSession } from "@/lib/session";
import { formatIsoDate } from "@/lib/dates";
import { ANNUAL_MONTHS_PAID, euros, OFFER, PLAN_OFFERS, whatsappLink, yearlyCents } from "@/lib/offer";
import { Icon } from "@/components/ui";
import { SignOutButton } from "@/components/sign-out-button";
import { SubmitButton } from "@/components/submit-button";
import { checkoutAction, requestSubscriptionAction } from "../actions";
import { stripeConfigured } from "@/server/billing";

export const metadata: Metadata = { title: "Après l'essai" };

export default async function SubscriptionPage({ searchParams }: PageProps<"/abonnement">) {
  const sp = await searchParams;
  const online = stripeConfigured();
  const error = typeof sp.erreur === "string" ? sp.erreur : sp.paiement === "annule" ? "Paiement annulé : rien n'a été prélevé. Vous pouvez réessayer quand vous voulez." : null;
  const session = await requireSession();
  const trial = session.trial;
  if (session.orgStatus !== "active" || (trial.kind !== "running" && trial.kind !== "expired")) redirect("/");
  const expired = trial.kind === "expired";
  const requested = session.subscribeRequestedAt;
  const db = await getDb();
  const [{ n }] = await db
    .select({ n: count() })
    .from(memberships)
    .where(and(eq(memberships.orgId, session.orgId), eq(memberships.active, true)));
  const team = Math.max(1, Number(n));
  // Pro par défaut (formule visée) ; Expert à partir de 6 personnes.
  const suggested = team >= 6 ? "expert" : "pro";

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
        ) : trial.daysLeft === 0 ? (
          "C'est le dernier jour de votre essai."
        ) : (
          `Il reste ${trial.daysLeft} jour${trial.daysLeft > 1 ? "s" : ""} d'essai, jusqu'au ${formatIsoDate(trial.endsOn, "long")} inclus.`
        )}
      </p>

      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
          {error}
        </p>
      )}

      {requested && !online ? (
        <div className="mt-5 rounded-2xl bg-emerald-50 p-4 text-sm ring-1 ring-emerald-200">
          <p className="flex items-center gap-2 font-bold text-emerald-900">
            <Icon name="check" className="size-5 shrink-0" />
            Demande envoyée le{" "}
            {requested.toLocaleDateString("fr-FR", { timeZone: session.orgTimezone, day: "numeric", month: "long", year: "numeric" })}
          </p>
          <p className="mt-1 text-emerald-900">{OFFER.founderName} vous rappelle pour mettre en place l&apos;abonnement. Vous gardez tout ce que vous avez saisi.</p>
        </div>
      ) : (
        <form action={requestSubscriptionAction} className="mt-5 space-y-4">
          <fieldset>
            <legend className="mb-2 text-sm font-bold">Choisissez votre formule</legend>
            <div className="space-y-2">
              {PLAN_OFFERS.map((p) => (
                <label
                  key={p.key}
                  className="flex cursor-pointer items-start gap-3 rounded-2xl p-3 ring-1 ring-slate-200 has-[:checked]:bg-brand-50 has-[:checked]:ring-2 has-[:checked]:ring-brand-600"
                >
                  <input type="radio" name="plan" value={p.key} defaultChecked={p.key === suggested} className="mt-1 size-5 accent-brand-600" />
                  <span className="flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="font-bold">
                        {p.name}
                        {p.featured && <span className="ml-2 rounded-full bg-brand-600 px-2 py-0.5 text-xs text-white">Conseillé</span>}
                      </span>
                      <span className="whitespace-nowrap font-bold">{euros(p.monthlyCents)} € HT/mois</span>
                    </span>
                    <span className="block text-sm text-slate-600">
                      {p.usersIncluded} utilisateur{p.usersIncluded > 1 ? "s" : ""} inclus, puis {euros(p.extraUserCents)} € par compte en plus
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-bold">Paiement</legend>
            <div className="grid grid-cols-2 gap-2">
              <label className="cursor-pointer rounded-xl p-3 text-sm ring-1 ring-slate-200 has-[:checked]:bg-brand-50 has-[:checked]:ring-2 has-[:checked]:ring-brand-600">
                <input type="radio" name="billing" value="mensuel" defaultChecked className="sr-only" />
                <span className="block font-bold">Mensuel</span>
                <span className="text-slate-600">Sans engagement</span>
              </label>
              <label className="cursor-pointer rounded-xl p-3 text-sm ring-1 ring-slate-200 has-[:checked]:bg-brand-50 has-[:checked]:ring-2 has-[:checked]:ring-brand-600">
                <input type="radio" name="billing" value="annuel" className="sr-only" />
                <span className="block font-bold">Annuel</span>
                <span className="text-slate-600">{12 - ANNUAL_MONTHS_PAID} mois offerts</span>
              </label>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              En annuel : Essentiel {euros(yearlyCents(PLAN_OFFERS[0]))} €, Pro {euros(yearlyCents(PLAN_OFFERS[1]))} €, Expert{" "}
              {euros(yearlyCents(PLAN_OFFERS[2]))} € HT par an.
            </p>
          </fieldset>
          <div>
            <label htmlFor="users" className="mb-1.5 block text-sm font-bold">
              Nombre d&apos;utilisateurs
            </label>
            <input id="users" name="users" type="number" min={1} max={50} defaultValue={team} className="input w-28" />
          </div>
          {online ? (
            <>
              <SubmitButton className="w-full" pendingLabel="Ouverture du paiement…" formAction={checkoutAction}>
                Payer en ligne et continuer
              </SubmitButton>
              <p className="text-center text-xs text-slate-500">
                Paiement sécurisé par Stripe, par carte ou prélèvement. Facture envoyée par e-mail à chaque échéance. Sans engagement en mensuel.
              </p>
              {!requested && (
                <button type="submit" className="w-full text-center text-sm font-bold text-brand-700 underline">
                  Je préfère que {OFFER.founderName} me rappelle
                </button>
              )}
            </>
          ) : (
            <>
              <SubmitButton className="w-full" pendingLabel="Envoi…">
                Je veux continuer après l&apos;essai
              </SubmitButton>
              <p className="text-center text-xs text-slate-500">Aucun paiement maintenant : {OFFER.founderName} vous rappelle pour tout mettre en place.</p>
            </>
          )}
        </form>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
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
        <a href={whatsappLink(`Bonjour, je suis ${session.fullName} (${session.orgName}) et j'ai une question sur l'abonnement ClimTerrain.`)} className="text-sm font-bold text-emerald-800 underline">
          Une question ? WhatsApp
        </a>
      </div>
    </div>
  );
}
