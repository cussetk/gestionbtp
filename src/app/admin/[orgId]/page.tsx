import { ResetLinkPanel } from "@/components/reset-link";
import { adminResetLinkAction } from "../actions";
import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/session";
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
  const session = await requirePlatformAdmin();
  const { orgId } = await params;
  const { org, members, events } = await loadOr404(orgId, () =>
    getOrganizationForAdmin({ userId: session.userId, isPlatformAdmin: session.isPlatformAdmin }, orgId),
  );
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
      <PageHeader title={org.name} subtitle={<StatusBadge status={org.status} />} back="/admin" />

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

      <SectionTitle>Décision</SectionTitle>
      <Card>
        <StatusActions orgId={org.id} status={org.status} orgName={org.name} />
      </Card>

      <SectionTitle>Formule</SectionTitle>
      <Card>
        {org.plan === "demo" ? <p className="text-sm text-slate-600">Espace de démonstration (géré depuis la page Démo).</p> : <PlanForm orgId={org.id} plan={org.plan} />}
        {org.plan === "essai" && (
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
            <div className="mt-2">
              <ResetLinkPanel action={adminResetLinkAction} fields={{ orgId: org.id, userId: m.userId }} who={m.fullName} />
            </div>
          </li>
        ))}
      </ul>

      <SectionTitle>Journal et notes</SectionTitle>
      <Card className="space-y-3">
        <NoteForm orgId={org.id} />
        {events.length === 0 ? (
          <p className="text-sm text-slate-500">Aucun évènement.</p>
        ) : (
          <ul className="space-y-2">
            {events.map((ev) => (
              <li key={ev.id} className="border-l-2 border-slate-200 pl-3 text-sm">
                <p>
                  <span className="font-bold capitalize">{ev.action}</span>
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
      <p className="mt-4 px-1 text-xs text-slate-400">
        Par respect du RGPD, l&apos;espace gestionnaire ne montre pas les données métier des clients (fiches, devis, factures).
      </p>
    </>
  );
}
