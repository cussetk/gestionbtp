import type { Metadata } from "next";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { can, permissionLabel } from "@/lib/permissions";
import { listTeam } from "@/server/team";
import { absentToday, complianceAlerts, listLeaves } from "@/server/hr";
import { formatDate, formatIsoDate } from "@/lib/dates";
import { Card, EmptyState, Fab, Icon, PageHeader, SectionTitle, buttonStyles, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { LeaveList } from "@/components/hr/leave-list";
import { revokeInvitationAction } from "./actions";

export const metadata: Metadata = { title: "Mon équipe" };

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export default async function TeamPage() {
  const session = await requirePermission("equipe.gerer");
  const ctx = toCtx(session);
  const rh = can(session, "rh.gerer");
  const [{ members, pending }, alerts, absent, requests] = await Promise.all([
    listTeam(ctx),
    rh ? complianceAlerts(ctx) : [],
    rh ? absentToday(ctx) : new Map<string, string>(),
    rh ? listLeaves(ctx, { status: ["demande"] }) : [],
  ]);
  const tz = session.orgTimezone;
  const alertsOf = (userId: string) => alerts.filter((a) => a.href.startsWith(`/equipe/${userId}?`));
  const groups = [
    { title: "Salariés", list: members.filter((m) => m.kind === "salarie") },
    { title: "Sous-traitants", list: members.filter((m) => m.kind === "sous_traitant") },
  ];

  return (
    <div className="lg:max-w-4xl">
      <PageHeader title="Mon équipe" subtitle={`${members.filter((m) => m.active).length} personne(s), ${members.filter((m) => m.active && m.canLogin).length} avec accès au logiciel`} back="/plus" />
      <div className="mb-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <Link href="/equipe/salarie" className={cx(buttonStyles.primary, "px-4")} data-testid="add-employee">
          <Icon name="plus" /> Salarié
        </Link>
        <Link href="/equipe/sous-traitant" className={cx(buttonStyles.secondary, "px-4")}>
          <Icon name="plus" /> Sous-traitant
        </Link>
        <Link href="/equipe/inviter" className={cx(buttonStyles.secondary, "px-4")}>
          <Icon name="mail" /> Inviter par e-mail
        </Link>
        {rh && (
          <a href="/equipe/registre" target="_blank" rel="noopener" className={cx(buttonStyles.ghost, "px-4")}>
            <Icon name="book" /> Registre du personnel
          </a>
        )}
      </div>

      {requests.length > 0 && (
        <section className="mb-6" data-testid="team-leave-requests">
          <h2 className="mb-2 flex items-center gap-2 px-1 text-[15px] font-bold text-slate-700">
            <Icon name="sun" className="size-4" /> Congés à valider ({requests.length})
          </h2>
          <LeaveList leaves={requests} canDecide canCancel={false} today="" showName />
        </section>
      )}

      {groups.map((g) =>
        g.list.length === 0 ? null : (
          <section key={g.title} className="mb-6">
            <h2 className="mb-2 px-1 text-[15px] font-bold text-slate-700">
              {g.title} ({g.list.length})
            </h2>
            <ul className="grid gap-2 sm:grid-cols-2" data-testid={`team-${g.title}`}>
              {g.list.map((m) => {
                const isOwner = m.role === "proprietaire";
                const isMe = m.userId === session.userId;
                const st = m.kind === "sous_traitant";
                const mine = alertsOf(m.userId);
                const danger = mine.some((a) => a.status === "expire");
                const away = absent.get(m.userId);
                const link = !(isMe && !rh);
                const body = (
                  <>
                    <span className={cx("grid size-12 shrink-0 place-items-center rounded-2xl font-bold text-white", !m.active ? "bg-slate-300" : st ? "bg-copper-500" : "bg-glacier-900")} aria-hidden>
                      {st ? <Icon name="truck" /> : initials(m.fullName)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold">
                        {m.fullName}
                        {isMe && <span className="ml-1 text-sm font-normal text-slate-500">(vous)</span>}
                      </span>
                      <span className="block truncate text-sm text-slate-500">
                        {isOwner ? "Dirigeant · tous les droits" : (m.title ?? (st ? "Sous-traitant" : "Salarié"))}
                        {!m.active && " · désactivé"}
                      </span>
                      <span className="mt-1.5 flex flex-wrap gap-1">
                        {!isOwner && (
                          <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ring-1", m.canLogin ? "bg-brand-50 text-brand-800 ring-brand-100" : "bg-slate-100 text-slate-600 ring-slate-200")}>
                            <Icon name={m.canLogin ? "key" : "ban"} className="size-3" />
                            {m.canLogin ? `${m.permissions.length} droit${m.permissions.length > 1 ? "s" : ""}` : "Sans accès"}
                          </span>
                        )}
                        {away && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-800 ring-1 ring-sky-200">
                            <Icon name="sun" className="size-3" /> Absent jusqu&apos;au {formatIsoDate(away, "medium")}
                          </span>
                        )}
                        {mine.length > 0 && (
                          <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ring-1", danger ? "bg-red-50 text-red-800 ring-red-200" : "bg-amber-50 text-amber-900 ring-amber-200")}>
                            <Icon name="alert" className="size-3" /> {mine.length} document{mine.length > 1 ? "s" : ""}
                          </span>
                        )}
                      </span>
                      {!isOwner && m.canLogin && m.permissions.length > 0 && <span className="mt-1 block truncate text-xs text-slate-400">{m.permissions.slice(0, 2).map(permissionLabel).join(", ")}</span>}
                    </span>
                  </>
                );
                return (
                  <li key={m.userId}>
                    {link ? (
                      <Link href={`/equipe/${m.userId}`} className="glass flex h-full items-start gap-3 rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/70 hover:ring-brand-300">
                        {body}
                        <Icon name="chevron" className="mt-3 size-5 text-slate-400" />
                      </Link>
                    ) : (
                      <div className="glass flex h-full items-start gap-3 rounded-2xl bg-white p-3.5 ring-1 ring-slate-200/70">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ),
      )}

      <SectionTitle>Invitations en attente ({pending.length})</SectionTitle>
      {pending.length === 0 ? (
        <EmptyState title="Aucune invitation en attente">Invitez un technicien, une secrétaire ou votre comptable : il reçoit un lien et choisit son mot de passe.</EmptyState>
      ) : (
        <div className="space-y-2">
          {pending.map((inv) => (
            <Card key={inv.id} className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{inv.fullName}</p>
                <p className="truncate text-sm text-slate-500">{inv.email}</p>
                <p className="text-xs text-slate-400">Expire le {formatDate(inv.expiresAt, tz)}</p>
              </div>
              <form action={revokeInvitationAction}>
                <input type="hidden" name="id" value={inv.id} />
                <SubmitButton variant="danger" pendingLabel="…" confirm={`Annuler l'invitation de ${inv.fullName} ?`}>
                  Annuler
                </SubmitButton>
              </form>
            </Card>
          ))}
          <p className="px-1 text-xs text-slate-500">Lien perdu ? Recréez l&apos;invitation : l&apos;ancien lien sera annulé.</p>
        </div>
      )}

      <Fab href="/equipe/salarie" label="Salarié" />
    </div>
  );
}
