import { ResetLinkPanel } from "@/components/reset-link";
import { adminResetLinkAction } from "../actions";
import type { Metadata } from "next";
import { requireAdmin } from "@/lib/session";
import { adminCan } from "@/lib/admin-roles";
import { orgsHealth } from "@/server/admin-metrics";
import { orgBillingEvents, orgSubscription, stripeConfigured } from "@/server/billing";
import { eurosShort, isLive } from "@/lib/billing";
import { planByKey } from "@/lib/offer";
import { localDate } from "@/lib/dates";
import { MODULE_LABEL } from "@/lib/health";
import { actionLabel } from "@/server/admin-security";
import { HealthBadge, SubscriptionBadge } from "@/components/admin/admin-ui";
import { ManualPaymentForm, ManualSubscriptionForm, StopSubscriptionForm } from "@/components/admin/subscription-admin";
import { getOrganizationForAdmin } from "@/server/admin";
import { orgProgress } from "@/server/onboarding";
import { MAIL_DAYS, type MailKey } from "@/lib/onboarding";
import { loadOr404 } from "@/lib/page-helpers";
import { formatDate, formatDateTime, formatIsoDate } from "@/lib/dates";
import { formatPhone, whatsappLink } from "@/lib/text";
import { ActionRow, Card, Icon, PageHeader, SectionTitle } from "@/components/ui";
import { ProgressBar } from "@/components/onboarding/onboarding-card";
import { StatusBadge } from "@/components/status-badge";
import { NoteForm, PlanForm, StatusActions, TrialEndForm } from "@/components/admin-forms";

export const metadata: Metadata = { title: "Entreprise" };

const ZONES: Record<string, string> = {
  "Europe/Paris": "Métropole",
  "America/Guadeloupe": "Guadeloupe",
  "America/Martinique": "Martinique",
  "America/Cayenne": "Guyane",
  "Indian/Reunion": "La Réunion",
  "Indian/Mayotte": "Mayotte",
};

export default async function AdminOrgPage({ params }: PageProps<"/admin/[orgId]">) {
  const session = await requireAdmin("entreprises");
  const role = session.admin.role;
  const { orgId } = await params;
  const { org, members, events } = await loadOr404(orgId, () =>
    getOrganizationForAdmin({ userId: session.userId, isPlatformAdmin: session.isPlatformAdmin }, orgId),
  );
  const [health, sub, payments] = await Promise.all([
    org.plan !== "demo" ? orgsHealth([orgId]).then((m) => m.get(orgId) ?? null) : null,
    orgSubscription(orgId),
    orgBillingEvents(orgId, 12),
  ]);
  const paid = payments.filter((p) => (p.type === "invoice.paid" || p.type === "paiement_manuel") && p.amountCents);
  const owner = members.find((m) => m.role === "proprietaire");
  const progress = org.status === "active" && org.plan !== "demo" ? await orgProgress(org.id) : null;
  const mails = (Object.keys(MAIL_DAYS) as MailKey[]).map((k) => ({ key: k, at: org.onboardingEmails[k] ?? null }));
  const nudge =
    owner?.phone && progress?.next
      ? whatsappLink(
          owner.phone,
          `Bonjour ${owner.fullName.split(" ")[0]}, c'est Kévin de ClimTerrain. Je vois que l'étape « ${progress.next.title.toLowerCase()} » n'est pas encore faite. Voulez-vous qu'on la fasse ensemble au téléphone, en 10 minutes ?`,
        )
      : null;

  return (
    <>
      <PageHeader title={org.name} subtitle={<StatusBadge status={org.status} />} back="/admin/entreprises" />

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start lg:gap-6">
      <div className="min-w-0">

      <Card className="space-y-1">
        <p className="text-sm text-slate-600">
          Créé le {formatDate(org.createdAt)} · {ZONES[org.timezone] ?? org.timezone} · {org.clientCount} client(s)
          {org.siret ? ` · SIRET ${org.siret}` : ""}
        </p>
        {org.statusReason && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Motif de suspension : {org.statusReason}</p>}
        {owner && (
          <>
            <p className="pt-2 text-sm font-medium">Propriétaire : {owner.fullName}</p>
            <ActionRow href={`mailto:${owner.email}`} icon="mail" hint="Écrire">
              {owner.email}
            </ActionRow>
            {owner.phone && (
              <>
                <ActionRow href={`tel:${owner.phone}`} icon="phone" hint="Appeler">
                  {formatPhone(owner.phone)}
                </ActionRow>
                {whatsappLink(owner.phone) && (
                  <ActionRow href={whatsappLink(owner.phone)!} icon="whatsapp" hint="WhatsApp" external>
                    Écrire sur WhatsApp
                  </ActionRow>
                )}
              </>
            )}
          </>
        )}
      </Card>

      {progress && (
        <>
          <SectionTitle>
            Prise en main : {progress.done} sur {progress.total}
          </SectionTitle>
          <Card className="space-y-3">
            <ProgressBar done={progress.done} total={progress.total} />
            <ol className="space-y-1.5 text-sm">
              {progress.steps.map((s) => (
                <li key={s.key} className={`flex items-center gap-2 ${s.key === progress.next?.key ? "font-bold text-ink" : s.done ? "text-slate-600" : "text-slate-400"}`}>
                  {s.done ? <Icon name="check" className="size-4 shrink-0 text-emerald-600" /> : <span className="size-4 shrink-0 rounded-full ring-1 ring-current" />}
                  <span className="min-w-0 flex-1">{s.title}</span>
                  {s.doneAt && <span className="shrink-0 text-xs text-slate-500">{formatIsoDate(s.doneAt, "medium")}</span>}
                  {s.key === progress.next?.key && <span className="shrink-0 text-xs text-amber-700">prochaine étape</span>}
                </li>
              ))}
            </ol>
            {nudge && (
              <ActionRow href={nudge} icon="whatsapp" hint="Message prêt à envoyer" external>
                Proposer de l&apos;aide sur WhatsApp
              </ActionRow>
            )}
            {org.plan === "essai" && (
              <p className="border-t border-slate-100 pt-3 text-xs text-slate-500">
                Conseils par e-mail :{" "}
                {org.onboardingEmailsStoppedAt
                  ? `arrêtés par le client le ${formatDateTime(org.onboardingEmailsStoppedAt)}.`
                  : mails
                      .map((m) => `J${MAIL_DAYS[m.key]} ${m.at ? (m.at.startsWith("saute") ? "sauté" : `envoyé le ${formatDate(new Date(m.at))}`) : "à venir"}`)
                      .join(", ")}
              </p>
            )}
          </Card>
        </>
      )}

      <SectionTitle>Comptes ({members.length})</SectionTitle>
      <ul className="divide-y divide-slate-100 overflow-hidden glass rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        {members.map((m) => (
          <li key={m.userId} className="px-4 py-3 text-sm">
            <p className="font-medium">
              {m.fullName} <span className="font-normal text-slate-500">· {m.role === "proprietaire" ? "Propriétaire" : (m.title ?? "Membre")}</span>
              {!m.active && <span className="text-red-600"> · désactivé</span>}
            </p>
            <p className="text-slate-500">
              {m.email} · dernière connexion {formatDateTime(m.lastLoginAt)}
            </p>
            {adminCan(role, "support") && <div className="mt-2">
              <ResetLinkPanel action={adminResetLinkAction} fields={{ orgId: org.id, userId: m.userId }} who={m.fullName} />
            </div>}
          </li>
        ))}
      </ul>

      <SectionTitle>Journal et notes</SectionTitle>
      <Card className="space-y-3">
        {adminCan(role, "support") && <NoteForm orgId={org.id} />}
        {events.length === 0 ? (
          <p className="text-sm text-slate-500">Aucun évènement.</p>
        ) : (
          <ul className="space-y-2">
            {events.map((ev) => (
              <li key={ev.id} className="border-l-2 border-slate-200 pl-3 text-sm">
                <p>
                  <span className="font-bold">{actionLabel(ev.action)}</span>
                  {ev.detail && <span className="text-slate-700"> — {ev.detail}</span>}
                </p>
                <p className="text-xs text-slate-400">
                  {formatDateTime(ev.createdAt)} · {ev.adminName ?? "le client"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
      </div>
      <aside className="min-w-0">
        {health && (
          <>
            <SectionTitle>Santé du compte</SectionTitle>
            <Card className="space-y-3" >
              <div className="flex items-center justify-between gap-2" data-testid="org-health">
                <HealthBadge level={health.level} />
                <span className="text-xs text-slate-500">
                  {health.lastLoginAt ? `Dernière connexion le ${formatDate(health.lastLoginAt)}` : "Jamais connecté"}
                </span>
              </div>
              {health.reasons.length > 0 && (
                <ul className="space-y-1 text-sm text-slate-700">
                  {health.reasons.map((r) => (
                    <li key={r} className="flex gap-2">
                      <span className="mt-2 size-1.5 shrink-0 rounded-full bg-slate-400" aria-hidden />
                      {r}
                    </li>
                  ))}
                </ul>
              )}
              <dl className="grid grid-cols-3 gap-2 text-center">
                {[
                  { k: "Utilisateurs actifs", v: `${health.activeUsers30}/${health.members}` },
                  { k: "Devis et factures", v: health.docsMonth },
                  { k: "Interventions", v: health.interventionsMonth },
                ].map((x) => (
                  <div key={x.k} className="rounded-xl bg-slate-50 px-2 py-2">
                    <dt className="text-[11px] leading-tight text-slate-500">{x.k}</dt>
                    <dd className="mt-0.5 text-lg font-bold tabular-nums">{x.v}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs text-slate-500">Sur 30 jours. Modules utilisés : {health.modules.length ? health.modules.map((m) => MODULE_LABEL[m] ?? m).join(", ") : "aucun"}.</p>
            </Card>
          </>
        )}

        {org.plan !== "demo" && (
          <>
            <SectionTitle>Abonnement</SectionTitle>
            <Card className="space-y-4" >
              {sub ? (
                <div data-testid="org-subscription">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold">
                      {planByKey(sub.planKey)?.name ?? sub.planKey} · {sub.cycle === "annuel" ? "annuel" : "mensuel"} · {sub.users} util.
                    </p>
                    <SubscriptionBadge status={sub.status} />
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    {eurosShort(sub.amountCents)} HT / {sub.cycle === "annuel" ? "an" : "mois"}
                    {isLive(sub.status) ? ` · ${eurosShort(sub.mrrCents)} de revenu mensuel` : ""}
                  </p>
                  <p className="text-xs text-slate-500">
                    {sub.provider === "stripe" ? "Paiement en ligne (Stripe)" : "Enregistré à la main"}
                    {sub.currentPeriodEnd ? ` · renouvellement le ${formatDate(sub.currentPeriodEnd)}` : ""}
                    {sub.cancelAtPeriodEnd ? " · résiliation demandée" : ""}
                    {sub.pastDueSince ? ` · impayé depuis le ${formatDate(sub.pastDueSince)}` : ""}
                  </p>
                  {sub.note && <p className="mt-1 text-xs text-slate-500">Note : {sub.note}</p>}
                </div>
              ) : (
                <p className="text-sm text-slate-600">
                  Aucun abonnement.{" "}
                  {stripeConfigured() ? "Le client peut payer en ligne depuis sa page Abonnement." : "Paiement en ligne pas encore branché : enregistrez son abonnement ici s'il paie par virement."}
                </p>
              )}
              {adminCan(role, "abonnements") && (!sub || sub.provider === "manuel" || !isLive(sub.status)) && (
                <details className="group rounded-xl ring-1 ring-slate-200" open={!sub}>
                  <summary className="cursor-pointer list-none px-3 py-2.5 text-sm font-bold text-brand-700">{sub && isLive(sub.status) ? "Modifier l'abonnement" : "Enregistrer un abonnement (virement…)"}</summary>
                  <div className="border-t border-slate-100 p-3">
                    <ManualSubscriptionForm orgId={org.id} current={sub && isLive(sub.status) ? { planKey: sub.planKey, cycle: sub.cycle, users: sub.users, amountCents: sub.amountCents } : null} />
                  </div>
                </details>
              )}
              {adminCan(role, "abonnements") && sub?.provider === "manuel" && isLive(sub.status) && (
                <>
                  <details className="rounded-xl ring-1 ring-slate-200">
                    <summary className="cursor-pointer list-none px-3 py-2.5 text-sm font-bold text-brand-700">Noter un paiement reçu</summary>
                    <div className="border-t border-slate-100 p-3">
                      <ManualPaymentForm orgId={org.id} today={localDate("America/Guadeloupe")} />
                    </div>
                  </details>
                  <StopSubscriptionForm orgId={org.id} />
                </>
              )}
              {paid.length > 0 && (
                <div>
                  <p className="mb-1 text-sm font-bold text-slate-700">Paiements reçus</p>
                  <ul className="divide-y divide-slate-100 text-sm">
                    {paid.map((p) => (
                      <li key={p.id} className="flex items-center gap-2 py-1.5">
                        <span className="flex-1 text-slate-600">
                          {formatDate(p.occurredAt)} · {p.type === "paiement_manuel" ? (p.detail ?? "Virement") : "Stripe"}
                        </span>
                        {p.url ? (
                          <a href={p.url} target="_blank" rel="noopener noreferrer" className="font-bold tabular-nums text-brand-700">
                            {eurosShort(p.amountCents!)}
                          </a>
                        ) : (
                          <span className="font-bold tabular-nums">{eurosShort(p.amountCents!)}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          </>
        )}

      <SectionTitle>Décision</SectionTitle>
      <Card>
        {adminCan(role, "entreprises.decider") ? <StatusActions orgId={org.id} status={org.status} orgName={org.name} /> : <p className="text-sm text-slate-600">Réservé au propriétaire.</p>}
      </Card>

      <SectionTitle>Formule</SectionTitle>
      <Card>
        {!adminCan(role, "entreprises.decider") ? <p className="text-sm text-slate-600">Formule : {org.plan}</p> : org.plan === "demo" ? <p className="text-sm text-slate-600">Espace de démonstration (géré depuis la page Démo).</p> : <PlanForm orgId={org.id} plan={org.plan} />}
        {org.plan === "essai" && adminCan(role, "entreprises.decider") && (
          <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
            {org.trialEndsOn ? (
              <TrialEndForm orgId={org.id} endsOn={org.trialEndsOn} />
            ) : (
              <p className="text-sm text-slate-600">L&apos;essai de 14 jours démarrera à la validation de l&apos;espace.</p>
            )}
            {org.subscribeRequestedAt && (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-900">
                Veut continuer : demande faite le {formatDateTime(org.subscribeRequestedAt)}
              </p>
            )}
          </div>
        )}
      </Card>

      </aside>
      </div>
      <p className="mt-4 px-1 text-xs text-slate-400">
        Par respect du RGPD, l&apos;espace gestionnaire ne montre pas les données métier des clients (fiches, devis, factures).
      </p>
    </>
  );
}
