import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "@/components/link";
import { requirePermission, toCtx } from "@/lib/session";
import { can } from "@/lib/permissions";
import { getMember, isPlaceholderEmail } from "@/server/team";
import { getEmployeeProfile, leaveBalance, listLeaves, memberDocChecklist, memberRateHistory } from "@/server/hr";
import { memberInsights } from "@/server/insights";
import { loadOr404 } from "@/lib/page-helpers";
import { formatDateTime, formatIsoDate, localDate } from "@/lib/dates";
import { contractLabel, docAlertCount, expenseLabel, formatDaysX10 } from "@/lib/hr";
import { formatHours } from "@/lib/jobs";
import { euros } from "@/lib/catalog";
import { formatPhone } from "@/lib/text";
import { MemberAccess, SubcontractorForm } from "@/components/subcontractor-form";
import { ActionRow, Card, Icon, SectionTitle, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { MemberForm } from "@/components/member-form";
import { ResetLinkPanel } from "@/components/reset-link";
import { KpiTile, Tabs, type TabItem } from "@/components/tabs";
import { CostRevenueChart } from "@/components/charts/cost-revenue-chart";
import { DocChecklist } from "@/components/hr/doc-checklist";
import { LeaveForm } from "@/components/hr/leave";
import { LeaveBalance, LeaveList } from "@/components/hr/leave-list";
import { EmployeeProfileForm, RateForm } from "@/components/hr/employee-forms";
import { memberRateDeleteAction } from "../rh-actions";
import { memberResetLinkAction, setMemberActiveAction } from "../actions";

export const metadata: Metadata = { title: "Membre de l'équipe" };

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export default async function MemberPage({ params, searchParams }: PageProps<"/equipe/[userId]">) {
  const session = await requirePermission("equipe.gerer");
  const ctx = toCtx(session);
  const { userId } = await params;
  const sp = await searchParams;
  const member = await loadOr404(userId, () => getMember(ctx, userId));
  const self = userId === session.userId;
  const owner = member.role === "proprietaire";
  if (self && !can(session, "rh.gerer")) redirect("/equipe");
  const st = member.kind === "sous_traitant";
  const rh = can(session, "rh.gerer");
  const money = can(session, "chantiers.rentabilite");
  const today = localDate(session.orgTimezone);
  const realEmail = isPlaceholderEmail(member.email) ? null : member.email;
  const base = `/equipe/${userId}`;

  const [docs, profile, leaves] = await Promise.all([
    rh ? memberDocChecklist(ctx, userId) : null,
    rh && !st ? getEmployeeProfile(ctx, userId) : null,
    rh && !st ? listLeaves(ctx, { userId }) : [],
  ]);
  const docTodo = docs ? docAlertCount(docs.rows) : 0;
  const docDanger = docs?.rows.some((r) => r.status === "expire") ?? false;
  const pending = leaves.filter((l) => l.status === "demande").length;
  const onLeave = leaves.find((l) => l.status === "acceptee" && l.startOn <= today && l.endOn >= today);

  const tabs: TabItem[] = [{ key: "apercu", label: "Vue d'ensemble" }];
  if (rh) tabs.push({ key: "documents", label: "Documents", badge: docTodo, tone: docDanger ? "danger" : "warn" });
  if (rh && !st) tabs.push({ key: "conges", label: "Congés", badge: pending, tone: "info" });
  if (rh || st) tabs.push({ key: "fiche", label: st ? "Fiche entreprise" : "Fiche RH" });
  if (!owner && !self) tabs.push({ key: "acces", label: "Accès" });
  const wanted = Array.isArray(sp.onglet) ? sp.onglet[0] : sp.onglet;
  const tab = tabs.some((t) => t.key === wanted) ? wanted! : "apercu";

  const subtitle = [st ? "Sous-traitant" : owner ? "Dirigeant" : "Salarié", member.title, !member.active && "désactivé"].filter(Boolean).join(" · ");

  return (
    <div className="lg:max-w-5xl">
      <div className="mb-4 flex items-start gap-3 lg:mb-5">
        <Link href="/equipe" aria-label="Retour" className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-slate-600 hover:bg-slate-200/60">
          <Icon name="back" className="size-6" />
        </Link>
        <span className={cx("grid size-14 shrink-0 place-items-center rounded-2xl text-lg font-bold text-white", st ? "bg-copper-500" : "bg-glacier-900")} aria-hidden>
          {st ? <Icon name="truck" className="size-6" /> : initials(member.fullName)}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold leading-tight break-words lg:text-[26px]">{member.fullName}</h1>
          <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ring-1", member.canLogin ? "bg-brand-50 text-brand-800 ring-brand-100" : "bg-slate-100 text-slate-600 ring-slate-200")}>
              <Icon name={member.canLogin ? "key" : "ban"} className="size-3.5" />
              {member.canLogin ? "Accès au logiciel" : "Sans accès"}
            </span>
            {onLeave && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-bold text-sky-800 ring-1 ring-sky-200">
                <Icon name="sun" className="size-3.5" /> En congé jusqu&apos;au {formatIsoDate(onLeave.endOn, "medium")}
              </span>
            )}
            {docTodo > 0 && (
              <Link href={`${base}?onglet=documents`} className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ring-1", docDanger ? "bg-red-50 text-red-800 ring-red-200" : "bg-amber-50 text-amber-900 ring-amber-200")}>
                <Icon name="alert" className="size-3.5" /> {docTodo} document{docTodo > 1 ? "s" : ""} à traiter
              </Link>
            )}
          </div>
        </div>
      </div>

      <Tabs base={base} current={tab} items={tabs} />

      {tab === "apercu" && (
        <Overview
          userId={userId}
          kind={st ? "sous_traitant" : "salarie"}
          money={money}
          contact={{ email: realEmail, phone: member.phone }}
          docs={docs ? { todo: docTodo, total: docs.rows.filter((r) => r.status !== "non_concerne").length } : null}
          leave={profile || (rh && !st) ? leaveBalance(profile?.annualLeaveX10 ?? 300, leaves, today, session.orgTimezone) : null}
          pending={pending}
          canLogin={member.canLogin}
          lastLogin={member.canLogin ? (member.lastLoginAt ? formatDateTime(member.lastLoginAt, session.orgTimezone) : "jamais connecté") : null}
          contract={profile ? { label: contractLabel(profile.contractType), hiredOn: profile.hiredOn } : null}
          base={base}
          today={today}
          showAccess={!owner && !self}
        />
      )}

      {tab === "documents" && docs && (
        <>
          <p className="mb-4 max-w-3xl text-sm text-slate-600">
            {st
              ? "Obligation de vigilance : dès 5 000 € HT de travaux confiés, demandez ces pièces à la signature puis tous les 6 mois. L'application vous prévient un mois avant chaque échéance."
              : "Pièces attendues selon son poste. Les pièces d'identité se vérifient sur l'original : une copie n'est gardée que si vous le choisissez."}
          </p>
          <DocChecklist rows={docs.rows} owner={{ scope: "membre", userId }} kind={docs.scope} today={today} canEdit canMarkNa />
        </>
      )}

      {tab === "conges" && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-5">
            <LeaveBalance balance={leaveBalance(profile?.annualLeaveX10 ?? 300, leaves, today, session.orgTimezone)} />
            <Card>
              <h2 className="mb-3 font-bold">Saisir une absence</h2>
              <LeaveForm userId={userId} timeZone={session.orgTimezone} today={today} office />
            </Card>
          </div>
          <div>
            <h2 className="mb-2 px-1 text-[15px] font-bold text-slate-700">Demandes et absences</h2>
            <LeaveList leaves={leaves} canDecide canCancel="office" today={today} />
          </div>
        </div>
      )}

      {tab === "fiche" && st && (
        <div className="max-w-3xl">
          <SubcontractorForm
            userId={userId}
            grantable={session.permissions}
            orgName={session.orgName}
            initial={{
              companyName: member.profile?.companyName ?? member.fullName,
              contactName: member.profile?.contactName,
              phone: member.phone,
              specialty: member.profile?.specialty,
              siret: member.profile?.siret,
              notes: member.profile?.notes,
            }}
          />
          {(rh || money) && <CostSection userId={userId} today={today} />}
        </div>
      )}

      {tab === "fiche" && !st && (
        <div className="max-w-3xl">
          <EmployeeProfileForm
            userId={userId}
            initial={{
              fullName: member.fullName,
              phone: member.phone,
              position: profile?.position ?? member.title,
              qualification: profile?.qualification,
              contractType: profile?.contractType,
              hiredOn: profile?.hiredOn,
              leftOn: profile?.leftOn,
              birthDate: profile?.birthDate,
              nationality: profile?.nationality,
              sex: profile?.sex,
              weeklyHours: profile?.weeklyMinutes ? String(profile.weeklyMinutes / 60).replace(".", ",") : "",
              annualLeave: profile ? String(profile.annualLeaveX10 / 10).replace(".", ",") : "30",
              drivesCompanyVehicle: profile?.drivesCompanyVehicle ? "on" : "",
              needsWorkPermit: profile?.needsWorkPermit ? "on" : "",
              emergencyName: profile?.emergencyName,
              emergencyPhone: profile?.emergencyPhone,
              notes: profile?.notes,
            }}
          />
          <CostSection userId={userId} today={today} />
        </div>
      )}

      {tab === "acces" && (
        <div className="max-w-3xl">
          <Card className="mb-4 space-y-1">
            {realEmail && (
              <ActionRow href={`mailto:${realEmail}`} icon="mail" hint={member.canLogin ? "Identifiant de connexion" : "E-mail"}>
                {realEmail}
              </ActionRow>
            )}
            {member.phone && (
              <ActionRow href={`tel:${member.phone}`} icon="phone" hint="Appeler">
                {formatPhone(member.phone)}
              </ActionRow>
            )}
            {member.canLogin && <p className="pt-1 text-xs text-slate-500">Dernière connexion : {formatDateTime(member.lastLoginAt, session.orgTimezone)}</p>}
          </Card>
          <SectionTitle>Accès au logiciel</SectionTitle>
          <Card className="mb-4">
            <MemberAccess userId={userId} canLogin={member.canLogin} email={realEmail} name={member.fullName} orgName={session.orgName} />
          </Card>
          {member.active && member.canLogin && (
            <Card className="mb-4">
              <ResetLinkPanel action={memberResetLinkAction} fields={{ userId }} who={member.fullName} />
            </Card>
          )}
          {member.canLogin && (
            <>
              <SectionTitle>Ce qu&apos;il voit dans le logiciel</SectionTitle>
              <MemberForm userId={userId} title={member.title} permissions={member.permissions} grantable={session.permissions} />
            </>
          )}
          <form action={setMemberActiveAction} className="mt-8">
            <input type="hidden" name="userId" value={userId} />
            <input type="hidden" name="active" value={member.active ? "false" : "true"} />
            {member.active ? (
              <SubmitButton variant="danger" className="w-full" pendingLabel="…" confirm={`Désactiver ${member.fullName} ? Il sera déconnecté immédiatement. Son historique est conservé.`}>
                Désactiver ce membre
              </SubmitButton>
            ) : (
              <SubmitButton variant="secondary" className="w-full" pendingLabel="…">
                Réactiver ce membre
              </SubmitButton>
            )}
          </form>
        </div>
      )}
    </div>
  );
}

async function Overview({
  userId,
  kind,
  money,
  contact,
  docs,
  leave,
  pending,
  canLogin,
  lastLogin,
  contract,
  base,
  today,
  showAccess,
}: {
  userId: string;
  kind: "salarie" | "sous_traitant";
  money: boolean;
  contact: { email: string | null; phone: string | null };
  docs: { todo: number; total: number } | null;
  leave: ReturnType<typeof leaveBalance> | null;
  pending: number;
  canLogin: boolean;
  lastLogin: string | null;
  contract: { label: string; hiredOn: string | null } | null;
  base: string;
  today: string;
  showAccess: boolean;
}) {
  const session = await requirePermission("equipe.gerer");
  const ins = money ? await memberInsights(toCtx(session), userId, kind) : null;
  const gap = ins ? ins.totals.revenueCents - ins.totals.costCents : 0;
  const ratio = ins && ins.totals.costCents > 0 ? ins.totals.revenueCents / ins.totals.costCents : null;
  // Sous-traitant sans intervention dans l'app : on montre ce qui lui est confié, pas un « rapporté » à zéro.
  const subOnly = !!ins && kind === "sous_traitant" && ins.totals.siteMinutes === 0;
  const subSold = ins?.subcontracted.reduce((s, c) => s + c.soldHtCents, 0) ?? 0;
  const subShare = ins && subSold > 0 ? Math.round((ins.totals.costCents / subSold) * 100) : null;
  const occupancy = ins && ins.basis === "contrat" && ins.totals.paidMinutes > 0 ? Math.round((ins.totals.siteMinutes / ins.totals.paidMinutes) * 100) : null;
  return (
    <div className="space-y-5" data-testid="member-overview">
      {ins && (
        <>
          {subOnly ? (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <KpiTile label="Sous-traité sur 12 mois" value={euros(ins.totals.costCents)} sub="Coûts saisis et factures affectées" />
              <KpiTile label="Chantiers" value={String(ins.subcontracted.length)} sub="où il est intervenu" />
              <KpiTile label="Prix de vente de ces chantiers" value={euros(subSold)} sub="HT, devis signés" />
              <KpiTile label="Part de son coût" value={subShare == null ? "—" : `${subShare} %`} sub="dans le prix de vente de ces chantiers" />
            </div>
          ) : (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <KpiTile label="Rapporté sur 12 mois" value={euros(ins.totals.revenueCents)} sub="Part des chantiers facturés, au prorata de ses heures" />
              <KpiTile label="Coût sur 12 mois" value={euros(ins.totals.costCents)} sub={ins.basis === "contrat" ? "Heures payées × coût horaire chargé" : "Heures d'intervention et factures affectées"} />
              <KpiTile label="Écart" value={`${gap >= 0 ? "+" : "−"} ${euros(Math.abs(gap))}`} tone={gap >= 0 ? "pos" : "neg"} sub="Rapporté moins coût" />
              <KpiTile
                label="Pour 1 € de coût"
                value={ratio == null ? "—" : `${ratio.toLocaleString("fr-FR", { maximumFractionDigits: 2, minimumFractionDigits: 2 })} €`}
                sub="rapportés en chiffre d'affaires"
                tone={ratio == null ? undefined : ratio >= 1 ? "pos" : "neg"}
              />
            </div>
          )}
          {ins.missingRate && (
            <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
              <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
              <span>
                Coût horaire non renseigné sur une partie de la période : le coût est sous-estimé.{" "}
                <Link href={`${base}?onglet=fiche`} className="font-bold underline">
                  Renseigner son coût horaire
                </Link>
              </span>
            </p>
          )}
          <Card>
            <h2 className="font-bold">{subOnly ? "Ce qui lui a été confié, mois par mois" : "Ce qu'il coûte et ce qu'il rapporte, mois par mois"}</h2>
            <CostRevenueChart points={ins.months} label="Coût et rapport sur 12 mois" hideRevenue={subOnly} costLabel={subOnly ? "Sous-traité" : "Coût"} />
          </Card>
          <div className={cx("grid gap-5 lg:grid-cols-2", subOnly && "hidden")}>
            <Card>
              <h2 className="mb-3 font-bold">Temps</h2>
              <dl className="grid grid-cols-2 gap-3">
                {ins.basis === "contrat" && (
                  <div>
                    <dt className="text-sm text-slate-500">Heures payées</dt>
                    <dd className="text-xl font-bold tabular-nums">{formatHours(ins.totals.paidMinutes)}</dd>
                  </div>
                )}
                <div>
                  <dt className="text-sm text-slate-500">Heures sur intervention</dt>
                  <dd className="text-xl font-bold tabular-nums">{formatHours(ins.totals.siteMinutes)}</dd>
                </div>
                {occupancy != null && (
                  <div className="col-span-2">
                    <dt className="text-sm text-slate-500">Taux d&apos;occupation</dt>
                    <dd className="mt-1">
                      <div className="flex items-center gap-3">
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, occupancy)}%` }} />
                        </div>
                        <span className="font-bold tabular-nums">{occupancy} %</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">Part des heures payées passées en intervention (déplacements et atelier non comptés).</p>
                    </dd>
                  </div>
                )}
                {ins.currentHourlyCents != null && (
                  <div>
                    <dt className="text-sm text-slate-500">Coût horaire actuel</dt>
                    <dd className="text-xl font-bold tabular-nums">{euros(ins.currentHourlyCents)}</dd>
                  </div>
                )}
                {ins.salesCount > 0 && (
                  <div>
                    <dt className="text-sm text-slate-500">Devis signés (auteur)</dt>
                    <dd className="text-xl font-bold tabular-nums">{euros(ins.salesCents)}</dd>
                    <dd className="text-xs text-slate-500">
                      {ins.salesCount} devis HT sur 12 mois
                    </dd>
                  </div>
                )}
              </dl>
            </Card>
            <Card>
              <h2 className="mb-3 font-bold">Chantiers où il a le plus rapporté</h2>
              {ins.contributions.length === 0 ? (
                <p className="text-sm text-slate-500">Aucun chantier facturé avec ses interventions sur 12 mois.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {ins.contributions.map((c) => (
                    <li key={c.anchorId}>
                      <Link href={`/chantiers/${c.anchorId}`} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-slate-50">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{c.doc?.client ?? "Chantier"}</span>
                          <span className="block truncate text-xs text-slate-500">
                            {c.doc?.number}
                            {c.doc?.subject ? ` · ${c.doc.subject}` : ""} · {formatHours(c.minutes)}
                          </span>
                        </span>
                        <span className="font-bold tabular-nums">{euros(c.revenueCents)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
          {ins.subcontracted.length > 0 && (
            <Card>
              <h2 className="mb-3 font-bold">Chantiers sous-traités (12 mois)</h2>
              <ul className="divide-y divide-slate-100">
                {ins.subcontracted.map((c) => (
                  <li key={`${c.documentId}-${c.number}`}>
                    <Link href={`/chantiers/${c.documentId}`} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-slate-50">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{c.client}</span>
                        <span className="block truncate text-xs text-slate-500">
                          {c.number}
                          {c.subject ? ` · ${c.subject}` : ""}
                        </span>
                      </span>
                      <span className="text-right" data-testid="member-subcontracted">
                        <span className="block font-bold tabular-nums">{euros(c.costCents)} HT</span>
                        {c.soldHtCents > 0 && (
                          <span className="block text-xs tabular-nums text-slate-500">
                            {Math.round((c.costCents / c.soldHtCents) * 100)} % des {euros(c.soldHtCents)} vendus
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {ins.expenses.length > 0 && (
            <Card>
              <h2 className="mb-3 font-bold">Dépenses qui lui sont affectées</h2>
              <ul className="divide-y divide-slate-100 text-sm">
                {ins.expenses.slice(0, 8).map((x) => (
                  <li key={x.id}>
                    <Link href={`/factures-achat/${x.id}`} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-slate-50">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{x.supplierName}</span>
                        <span className="block text-xs text-slate-500">
                          {expenseLabel(x.expenseKind)} · {formatIsoDate(x.invoiceDate, "medium")}
                        </span>
                      </span>
                      <span className="font-bold tabular-nums">{euros(x.totalHtCents)} HT</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {docs && (
          <StatusCard href={`${base}?onglet=documents`} icon="shield" title="Documents" tone={docs.todo > 0 ? "warn" : "ok"}>
            {docs.todo > 0 ? `${docs.todo} à traiter sur ${docs.total}` : `${docs.total} pièce${docs.total > 1 ? "s" : ""} à jour`}
          </StatusCard>
        )}
        {leave && (
          <StatusCard href={`${base}?onglet=conges`} icon="sun" title="Congés" tone={pending > 0 ? "info" : "ok"}>
            {formatDaysX10(leave.leftX10)} restants{pending > 0 ? ` · ${pending} demande${pending > 1 ? "s" : ""} à valider` : ""}
          </StatusCard>
        )}
        {showAccess && (
          <StatusCard href={`${base}?onglet=acces`} icon={canLogin ? "key" : "ban"} title="Accès au logiciel" tone="ok">
            {canLogin ? (lastLogin === "jamais connecté" ? "Oui · pas encore connecté" : `Oui · dernière connexion ${lastLogin}`) : "Non : il figure dans le planning"}
          </StatusCard>
        )}
        {contract && (
          <StatusCard href={`${base}?onglet=fiche`} icon="badge" title="Contrat" tone="ok">
            {contract.label}
            {contract.hiredOn ? ` depuis le ${formatIsoDate(contract.hiredOn, "medium")}` : ""}
          </StatusCard>
        )}
        {(contact.phone || contact.email) && (
          <StatusCard href={contact.phone ? `tel:${contact.phone}` : `mailto:${contact.email}`} icon={contact.phone ? "phone" : "mail"} title="Contact" tone="ok">
            {contact.phone ? formatPhone(contact.phone) : contact.email}
          </StatusCard>
        )}
      </div>
      {!ins && <p className="text-sm text-slate-500">Les chiffres (coût, rapporté) sont visibles avec le droit « rentabilité des chantiers ».</p>}
      <p className="text-xs text-slate-500">Situation au {formatIsoDate(today, "medium")}. Les contrats d&apos;entretien ne sont pas encore répartis par technicien.</p>
    </div>
  );
}

function StatusCard({ href, icon, title, tone, children }: { href: string; icon: Parameters<typeof Icon>[0]["name"]; title: string; tone: "ok" | "warn" | "info"; children: React.ReactNode }) {
  return (
    <Link href={href} className="glass flex items-center gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200 hover:ring-brand-300">
      <span className={cx("grid size-10 shrink-0 place-items-center rounded-xl", tone === "warn" ? "bg-amber-50 text-amber-700" : tone === "info" ? "bg-brand-50 text-brand-700" : "bg-slate-100 text-slate-600")}>
        <Icon name={icon} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-bold">{title}</span>
        <span className="block truncate text-sm text-slate-600">{children}</span>
      </span>
      <Icon name="chevron" className="size-4 text-slate-400" />
    </Link>
  );
}

async function CostSection({ userId, today }: { userId: string; today: string }) {
  const session = await requirePermission("equipe.gerer");
  const history = await memberRateHistory(toCtx(session), userId);
  const current = history.find((h) => h.effectiveFrom <= today);
  return (
    <section className="mt-8" data-testid="cost-section">
      <h2 className="mb-1 px-1 text-lg font-bold">Coût horaire</h2>
      <p className="mb-3 px-1 text-sm text-slate-600">
        Sert à la rentabilité des chantiers et à sa vue d&apos;ensemble. Chaque changement garde sa date : les chantiers passés restent calculés avec le coût de l&apos;époque.
      </p>
      <Card className="space-y-4">
        <p>
          Coût actuel : <strong className="text-lg tabular-nums">{current ? euros(current.hourlyCostCents) : "non renseigné"}</strong>
          {current && <span className="text-slate-500"> / heure payée</span>}
        </p>
        {history.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <span className="min-w-32 text-slate-500">{h.effectiveFrom <= "2000-12-31" ? "Depuis le début" : `À partir du ${formatIsoDate(h.effectiveFrom, "medium")}`}</span>
                <span className="font-bold tabular-nums">{euros(h.hourlyCostCents)}</span>
                {h.grossHourlyCents != null && (
                  <span className="text-slate-500">
                    = {euros(h.grossHourlyCents)} brut{h.chargesRateBp != null ? ` + ${h.chargesRateBp / 100} % charges` : ""}
                    {h.leaveFundRateBp != null ? ` + ${h.leaveFundRateBp / 100} % caisse congés` : ""}
                  </span>
                )}
                <form action={memberRateDeleteAction} className="ml-auto">
                  <input type="hidden" name="id" value={h.id} />
                  <SubmitButton variant="ghost" className="min-h-9 px-2 text-sm text-slate-500" pendingLabel="…" confirm="Supprimer ce coût horaire ?">
                    Supprimer
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}
        <RateForm userId={userId} today={today} />
      </Card>
    </section>
  );
}
