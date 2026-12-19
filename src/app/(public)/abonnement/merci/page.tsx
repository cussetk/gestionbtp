import type { Metadata } from "next";
import Link from "@/components/link";
import { requireSession } from "@/lib/session";
import { BillingError, confirmCheckout, stripeConfigured } from "@/server/billing";
import { isLive, statusLabel } from "@/lib/billing";
import { planByKey } from "@/lib/offer";
import { Icon, buttonStyles } from "@/components/ui";

export const metadata: Metadata = { title: "Abonnement" };

/** Retour de la page de paiement Stripe. */
export default async function ThanksPage({ searchParams }: PageProps<"/abonnement/merci">) {
  const session = await requireSession();
  const sp = await searchParams;
  const id = typeof sp.session_id === "string" ? sp.session_id : "";
  let sub = null;
  let problem: string | null = null;
  if (stripeConfigured() && /^cs_[A-Za-z0-9_]+$/.test(id)) {
    try {
      sub = await confirmCheckout(id, session.orgId);
    } catch (e) {
      if (e instanceof BillingError) problem = e.message;
      else throw e;
    }
  }
  const ok = !!sub && isLive(sub.status);
  return (
    <div className="text-center">
      <div className={`mx-auto mb-3 grid size-12 place-items-center rounded-full ${ok ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-600"}`}>
        <Icon name={ok ? "check" : "clock"} className="size-7" />
      </div>
      <h1 className="mb-2 text-lg font-bold">{ok ? "Merci, votre abonnement est actif" : "Paiement en cours de validation"}</h1>
      <p className="text-sm text-slate-600">
        {ok
          ? `Formule ${planByKey(sub!.planKey)?.name ?? sub!.planKey}. La facture vous est envoyée par e-mail ; vous la retrouvez aussi dans Réglages, Mon abonnement.`
          : (problem ?? `Statut : ${sub ? statusLabel(sub.status) : "en attente de confirmation de Stripe"}. Cela prend parfois une minute, surtout pour un prélèvement.`)}
      </p>
      <div className="mt-6 flex flex-col gap-2">
        <Link href="/" className={buttonStyles.primary}>
          Accéder à l&apos;application
        </Link>
        {!ok && (
          <Link href={`/abonnement/merci?session_id=${encodeURIComponent(id)}`} className="text-sm font-bold text-brand-700 underline">
            Vérifier à nouveau
          </Link>
        )}
      </div>
    </div>
  );
}
