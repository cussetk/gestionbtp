import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission } from "@/lib/session";
import { orgBillingEvents, orgSubscription, stripeConfigured } from "@/server/billing";
import { isLive, statusLabel } from "@/lib/billing";
import { euros, OFFER, planByKey, whatsappLink } from "@/lib/offer";
import { formatDate, formatIsoDate } from "@/lib/dates";
import { Card, Icon, PageHeader, buttonStyles, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { billingPortalAction } from "./actions";

export const metadata: Metadata = { title: "Mon abonnement" };

const EVENT_LABEL: Record<string, string> = {
  "invoice.paid": "Paiement reçu",
  "invoice.payment_failed": "Échec de paiement",
  paiement_manuel: "Paiement reçu (virement)",
};

export default async function MySubscriptionPage({ searchParams }: PageProps<"/reglages/abonnement">) {
  const session = await requirePermission("reglages.gerer");
  const sp = await searchParams;
  const [sub, events] = await Promise.all([orgSubscription(session.orgId), orgBillingEvents(session.orgId)]);
  const plan = sub ? planByKey(sub.planKey) : null;
  const payments = events.filter((e) => e.type in EVENT_LABEL);
  const tz = session.orgTimezone;
  return (
    <div className="max-w-3xl">
      <PageHeader title="Mon abonnement" subtitle="Votre formule ClimTerrain et ses factures" />
      {typeof sp.erreur === "string" && (
        <p role="alert" className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
          {sp.erreur}
        </p>
      )}
      {!sub ? (
        <Card className="space-y-2">
          <p className="font-bold">{session.trial.kind === "running" ? `Essai gratuit jusqu'au ${formatIsoDate(session.trial.endsOn, "long")}` : "Pas d'abonnement payant"}</p>
          <p className="text-sm text-slate-600">
            {session.trial.kind === "running" ? "Choisissez votre formule quand vous voulez : vous gardez tout ce que vous avez saisi." : `Votre accès est géré directement avec ${OFFER.founderName}.`}
          </p>
          {session.trial.kind === "running" && (
            <Link href="/abonnement" className={cx(buttonStyles.primary, "mt-2")}>
              Choisir ma formule
            </Link>
          )}
        </Card>
      ) : (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-start gap-3">
            <span className="grid size-12 place-items-center rounded-2xl bg-brand-50 text-brand-700">
              <Icon name="badge" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-bold">ClimTerrain {plan?.name ?? sub.planKey}</p>
              <p className="text-sm text-slate-600">
                {sub.users} utilisateur{sub.users > 1 ? "s" : ""}, {euros(sub.amountCents)} € HT / {sub.cycle === "annuel" ? "an" : "mois"}
              </p>
            </div>
            <span className={cx("rounded-full px-3 py-1 text-sm font-bold ring-1", isLive(sub.status) && sub.status !== "past_due" ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-amber-50 text-amber-900 ring-amber-200")}>
              {statusLabel(sub.status)}
            </span>
          </div>
          {sub.currentPeriodEnd && (
            <p className="text-sm text-slate-700">
              {sub.cancelAtPeriodEnd ? "Résiliation prévue : accès jusqu'au " : "Prochaine échéance le "}
              <strong>{formatDate(sub.currentPeriodEnd, tz)}</strong>.
            </p>
          )}
          {sub.status === "past_due" && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">Le dernier paiement n&apos;est pas passé. Mettez à jour votre moyen de paiement pour garder l&apos;accès.</p>
          )}
          {sub.provider === "stripe" && stripeConfigured() ? (
            <form action={billingPortalAction}>
              <SubmitButton className="w-full sm:w-auto" pendingLabel="Ouverture…">
                Gérer mon abonnement
              </SubmitButton>
              <p className="mt-2 text-xs text-slate-500">Factures, carte ou IBAN, changement de formule ou résiliation, sur l&apos;espace sécurisé de Stripe.</p>
            </form>
          ) : (
            <p className="text-sm text-slate-600">
              Abonnement réglé directement avec {OFFER.founderName}.{" "}
              <a href={whatsappLink(`Bonjour, je suis ${session.fullName} (${session.orgName}), une question sur mon abonnement.`)} className="font-bold text-emerald-800 underline">
                Le contacter sur WhatsApp
              </a>
            </p>
          )}
        </Card>
      )}
      {payments.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 px-1 text-[15px] font-bold text-slate-700">Paiements</h2>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
            {payments.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <span className="min-w-0 flex-1">
                  <span className={cx("block font-medium", e.type === "invoice.payment_failed" && "text-red-700")}>{EVENT_LABEL[e.type]}</span>
                  <span className="block text-slate-500">
                    {formatDate(e.occurredAt, tz)}
                    {e.detail ? ` · ${e.detail}` : ""}
                  </span>
                </span>
                {e.amountCents != null && <span className="font-bold tabular-nums">{euros(e.amountCents)} €</span>}
                {e.url && (
                  <a href={e.url} target="_blank" rel="noopener" className="font-bold text-brand-700">
                    Facture
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
