/**
 * Lot H — Opportunités et relances.
 *
 * L'application repère les clients à recontacter (entretien conseillé, contrôle d'étanchéité,
 * devis sans réponse, facture impayée, contrat à renouveler) et prépare le message. Rien ne
 * part tout seul : l'utilisateur l'envoie en 1 ou 2 clics depuis WhatsApp ou sa messagerie.
 * Une opportunité traitée disparaît pendant un délai réglable (relance suivante).
 */
import "server-only";
import { and, desc, eq, gt, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { withTenant, type Tx } from "@/db";
import {
  clients,
  companySettings,
  documents,
  equipments,
  interventionEquipments,
  interventions,
  maintenanceContracts,
  opportunityActions,
  organizations,
  sites,
} from "@/db/schema";
import { euros } from "@/lib/catalog";
import { addDays, formatIsoDate, localDate } from "@/lib/dates";
import { balanceSplit } from "@/lib/documents";
import { addMonths, equipmentKindLabel } from "@/lib/fluids";
import { fillTemplate, snoozeDays, templateFor, type OpportunityKind } from "@/lib/opportunities";
import { assertCan, can } from "@/lib/permissions";
import type { OpportunitySettingsInput } from "@/lib/validation";
import { NotFoundError, type Ctx } from "./clients";
import { equipmentsUnderContract, effectiveEnd } from "./contracts";
import { createShareLink } from "./documents";
import { ensureDefaults } from "./settings";

export class OpportunityError extends Error {}

export type Opportunity = {
  kind: OpportunityKind;
  refId: string;
  clientId: string;
  clientName: string;
  phone: string | null;
  email: string | null;
  title: string;
  detail: string;
  /** Date qui compte (échéance, dernier entretien…), pour trier. */
  date: string | null;
  message: string;
  /** Le message contient un lien vers le document : il est créé au moment de préparer l'envoi. */
  needsLink: boolean;
  planHref: string | null;
  docHref: string | null;
  subject: string;
};

async function loadSettings(tx: Tx, orgId: string) {
  const [org] = await tx.select().from(organizations).where(eq(organizations.id, orgId));
  await ensureDefaults(tx, orgId, org.timezone);
  const [s] = await tx.select().from(companySettings).where(eq(companySettings.orgId, orgId));
  return { org, s, today: localDate(org.timezone) };
}

function firstName(c: { type: string; firstName: string | null; lastName: string | null; displayName: string }) {
  if (c.firstName) return c.firstName;
  return c.type === "professionnel" ? "" : c.displayName;
}

/** Actions encore actives : opportunité masquée (envoyée récemment, reportée ou ignorée). */
async function hidden(tx: Tx, today: string): Promise<Set<string>> {
  const rows = await tx
    .select({ kind: opportunityActions.kind, refId: opportunityActions.refId })
    .from(opportunityActions)
    .where(and(isNull(opportunityActions.deletedAt), or(isNull(opportunityActions.until), gt(opportunityActions.until, today))));
  return new Set(rows.map((r) => `${r.kind}:${r.refId}`));
}

export async function listOpportunities(ctx: Ctx): Promise<{ today: string; items: Opportunity[] }> {
  assertCan(ctx, "relances.envoyer");
  return withTenant(ctx.orgId, async (tx) => {
    const { org, s, today } = await loadSettings(tx, ctx.orgId);
    const company = s.tradeName ?? org.name;
    const skip = await hidden(tx, today);
    const items: Opportunity[] = [];
    const base = (c: { type: string; firstName: string | null; lastName: string | null; displayName: string }) => ({ prenom: firstName(c), client: c.displayName, entreprise: company });

    // Appareils à revoir : entretien conseillé et contrôle d'étanchéité
    if (can(ctx, "clients.voir")) {
      const covered = await equipmentsUnderContract(tx);
      const busy = await tx
        .select({ id: interventionEquipments.equipmentId })
        .from(interventionEquipments)
        .innerJoin(interventions, eq(interventions.id, interventionEquipments.interventionId))
        .where(and(inArray(interventions.status, ["planifiee", "en_cours"]), isNull(interventions.deletedAt)));
      const planned = new Set(busy.map((b) => b.id));
      const limit = addMonths(today, -s.maintenanceReminderMonths);
      const soon = addDays(today, 30);
      const rows = await tx
        .select({ e: equipments, c: clients, siteLabel: sites.label, siteCity: sites.city })
        .from(equipments)
        .innerJoin(clients, eq(clients.id, equipments.clientId))
        .leftJoin(sites, eq(sites.id, equipments.siteId))
        .where(
          and(
            isNull(equipments.deletedAt),
            isNull(clients.deletedAt),
            eq(equipments.status, "en_service"),
            or(lte(sql`coalesce(${equipments.lastServiceOn}, ${equipments.installedOn})`, limit), lte(equipments.nextLeakCheckOn, soon), eq(equipments.leakOpen, true)),
          ),
        );
      const label = (e: (typeof rows)[number]["e"]) => [e.brand, e.model].filter(Boolean).join(" ") || equipmentKindLabel(e.kind);
      // Entretien : regroupé par lieu (un seul message pour tous les appareils d'une maison)
      const groups = new Map<string, typeof rows>();
      for (const r of rows) {
        if (planned.has(r.e.id) || covered.has(r.e.id)) continue;
        const ref = r.e.lastServiceOn ?? r.e.installedOn;
        if (!ref || ref > limit) continue;
        const key = r.e.siteId ?? r.e.clientId;
        groups.set(key, [...(groups.get(key) ?? []), r]);
      }
      for (const [key, list] of groups) {
        if (skip.has(`entretien:${key}`)) continue;
        const c = list[0].c;
        const oldest = list.map((r) => r.e.lastServiceOn ?? r.e.installedOn!).sort()[0];
        const months = Math.max(1, Math.round((+new Date(today) - +new Date(oldest)) / (30.44 * 86_400_000)));
        const appareils = list.map((r) => label(r.e)).join(", ");
        items.push({
          kind: "entretien",
          refId: key,
          clientId: c.id,
          clientName: c.displayName,
          phone: c.phone,
          email: c.email,
          title: `${list.length} appareil${list.length > 1 ? "s" : ""}${list[0].siteCity ? ` à ${list[0].siteCity}` : ""}`,
          detail: `Dernier passage ou pose le ${formatIsoDate(oldest, "medium")} (${months} mois) : ${appareils}`,
          date: oldest,
          message: fillTemplate(templateFor("entretien", s.messageTemplates), { ...base(c), appareils, mois: String(months) }),
          needsLink: false,
          planHref: `/interventions/nouvelle?client=${c.id}${list[0].e.siteId ? `&site=${list[0].e.siteId}` : ""}&type=entretien&equipement=${list[0].e.id}`,
          docHref: `/clients/${c.id}`,
          subject: `Entretien de votre climatisation`,
        });
      }
      for (const r of rows) {
        const due = r.e.leakOpen || (r.e.nextLeakCheckOn != null && r.e.nextLeakCheckOn <= soon);
        if (!due || planned.has(r.e.id) || skip.has(`etancheite:${r.e.id}`)) continue;
        const date = r.e.nextLeakCheckOn ?? today;
        items.push({
          kind: "etancheite",
          refId: r.e.id,
          clientId: r.c.id,
          clientName: r.c.displayName,
          phone: r.c.phone,
          email: r.c.email,
          title: label(r.e),
          detail: r.e.leakOpen ? "Fuite constatée, réparation à faire" : `Contrôle à faire avant le ${formatIsoDate(date, "medium")}${date < today ? " (en retard)" : ""}`,
          date,
          message: fillTemplate(templateFor("etancheite", s.messageTemplates), { ...base(r.c), appareils: label(r.e), date: formatIsoDate(date) }),
          needsLink: false,
          planHref: `/interventions/nouvelle?client=${r.c.id}${r.e.siteId ? `&site=${r.e.siteId}` : ""}&type=controle_etancheite&equipement=${r.e.id}`,
          docHref: `/parc/${r.e.id}`,
          subject: `Contrôle d'étanchéité de votre climatisation`,
        });
      }
    }

    // Devis sans réponse
    if (can(ctx, "devis.voir")) {
      const rows = await tx
        .select({ d: documents, c: clients })
        .from(documents)
        .innerJoin(clients, eq(clients.id, documents.clientId))
        .where(
          and(
            isNull(documents.deletedAt),
            eq(documents.type, "devis"),
            eq(documents.status, "finalise"),
            lte(documents.issueDate, addDays(today, -s.quoteFollowUpDays)),
            or(isNull(documents.validUntil), sql`${documents.validUntil} >= ${today}`),
            sql`not exists (select 1 from documents x where x.source_id = ${documents.id} and x.deleted_at is null and x.type in ('acompte','facture'))`,
          ),
        )
        .orderBy(desc(documents.issueDate));
      for (const { d, c } of rows) {
        if (skip.has(`devis:${d.id}`)) continue;
        items.push({
          kind: "devis",
          refId: d.id,
          clientId: c.id,
          clientName: c.displayName,
          phone: c.phone,
          email: c.email,
          title: `Devis ${d.number}, ${euros(d.totalTtcCents)} TTC`,
          detail: `Envoyé le ${formatIsoDate(d.issueDate!, "medium")}${d.validUntil ? `, valable jusqu'au ${formatIsoDate(d.validUntil, "medium")}` : ""}${d.subject ? `, ${d.subject}` : ""}`,
          date: d.issueDate,
          message: fillTemplate(templateFor("devis", s.messageTemplates), { ...base(c), numero: d.number, montant: `${euros(d.totalTtcCents)} TTC`, lien: "[lien du devis]" }),
          needsLink: true,
          planHref: null,
          docHref: `/documents/${d.id}`,
          subject: `Notre devis n° ${d.number}`,
        });
      }
    }

    // Factures impayées (échéance dépassée)
    if (can(ctx, "factures.voir")) {
      const rows = await tx
        .select({ d: documents, c: clients })
        .from(documents)
        .innerJoin(clients, eq(clients.id, documents.clientId))
        .where(
          and(
            isNull(documents.deletedAt),
            inArray(documents.type, ["facture", "acompte"]),
            ne(documents.status, "brouillon"),
            sql`${documents.dueDate} < ${today}`,
            // Part du client encore due (les primes avancées ont leur propre délai).
            sql`${documents.paidCents} - ${documents.primePaidCents} + ${documents.creditedCents} + ${documents.deductionCents} + ${documents.primeCents} < ${documents.totalTtcCents}`,
          ),
        )
        .orderBy(documents.dueDate);
      for (const { d, c } of rows) {
        if (skip.has(`impaye:${d.id}`)) continue;
        const left = balanceSplit(d).clientCents;
        items.push({
          kind: "impaye",
          refId: d.id,
          clientId: c.id,
          clientName: c.displayName,
          phone: c.phone,
          email: c.email,
          title: `Facture ${d.number} : ${euros(left)} à régler`,
          detail: `Échue le ${formatIsoDate(d.dueDate!, "medium")}`,
          date: d.dueDate,
          message: fillTemplate(templateFor("impaye", s.messageTemplates), { ...base(c), numero: d.number, montant: euros(left), date: formatIsoDate(d.dueDate!), lien: "[lien de la facture]" }),
          needsLink: true,
          planHref: null,
          docHref: `/documents/${d.id}`,
          subject: `Facture n° ${d.number}`,
        });
      }
    }

    // Contrats sans tacite reconduction qui arrivent à échéance
    if (can(ctx, "contrats.gerer")) {
      const rows = await tx
        .select({ k: maintenanceContracts, c: clients })
        .from(maintenanceContracts)
        .innerJoin(clients, eq(clients.id, maintenanceContracts.clientId))
        .where(and(isNull(maintenanceContracts.deletedAt), eq(maintenanceContracts.status, "actif"), eq(maintenanceContracts.tacitRenewal, false), lte(maintenanceContracts.endOn, addDays(today, 45))));
      for (const { k, c } of rows) {
        if (skip.has(`contrat:${k.id}`)) continue;
        const end = effectiveEnd(k, today)!;
        items.push({
          kind: "contrat",
          refId: k.id,
          clientId: c.id,
          clientName: c.displayName,
          phone: c.phone,
          email: c.email,
          title: k.title,
          detail: `Échéance le ${formatIsoDate(end, "medium")}${end < today ? " (dépassée)" : ""}`,
          date: end,
          message: fillTemplate(templateFor("contrat", s.messageTemplates), { ...base(c), contrat: k.title, date: formatIsoDate(end) }),
          needsLink: false,
          planHref: null,
          docHref: `/contrats/${k.id}`,
          subject: `Votre contrat d'entretien`,
        });
      }
    }

    items.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
    return { today, items };
  });
}

/** Devis / facture : crée le lien de consultation et renvoie le message complet. */
export async function prepareMessage(ctx: Ctx, kind: OpportunityKind, refId: string): Promise<{ message: string }> {
  assertCan(ctx, "relances.envoyer");
  if (kind !== "devis" && kind !== "impaye") throw new OpportunityError("Rien à préparer pour ce type.");
  const { items } = await listOpportunities(ctx);
  const item = items.find((i) => i.kind === kind && i.refId === refId);
  if (!item) throw new NotFoundError("Opportunité introuvable");
  const { token } = await createShareLink(ctx, refId);
  const link = `__ORIGIN__/d/${token}`;
  return withTenant(ctx.orgId, async (tx) => {
    const { s } = await loadSettings(tx, ctx.orgId);
    const [d] = await tx.select().from(documents).where(eq(documents.id, refId));
    const [c] = await tx.select().from(clients).where(eq(clients.id, d.clientId));
    const company = s.tradeName ?? (await tx.select({ n: organizations.name }).from(organizations).where(eq(organizations.id, ctx.orgId)))[0].n;
    const values = {
      prenom: firstName(c),
      client: c.displayName,
      entreprise: company,
      numero: d.number,
      lien: link,
      montant: kind === "devis" ? `${euros(d.totalTtcCents)} TTC` : euros(balanceSplit(d).clientCents),
      date: d.dueDate ? formatIsoDate(d.dueDate) : "",
    };
    return { message: fillTemplate(templateFor(kind, s.messageTemplates), values) };
  });
}

export async function recordAction(ctx: Ctx, input: { kind: OpportunityKind; refId: string; action: "envoye" | "plus_tard" | "ignore"; channel: string | null }): Promise<void> {
  assertCan(ctx, "relances.envoyer");
  await withTenant(ctx.orgId, async (tx) => {
    const { s, today } = await loadSettings(tx, ctx.orgId);
    let until: string | null;
    if (input.action === "ignore") until = input.kind === "entretien" ? addMonths(today, s.maintenanceReminderMonths) : null;
    else until = addDays(today, snoozeDays(input.kind, input.action, s));
    await tx.insert(opportunityActions).values({ orgId: ctx.orgId, kind: input.kind, refId: input.refId, action: input.action, channel: input.channel, until, createdBy: ctx.userId });
  });
}

/** Dernières relances envoyées (historique). */
export async function recentActions(ctx: Ctx, limit = 30) {
  assertCan(ctx, "relances.envoyer");
  return withTenant(ctx.orgId, (tx) =>
    tx.select().from(opportunityActions).where(isNull(opportunityActions.deletedAt)).orderBy(desc(opportunityActions.createdAt)).limit(limit),
  );
}

export async function getOpportunitySettings(ctx: Ctx) {
  assertCan(ctx, "relances.envoyer");
  return withTenant(ctx.orgId, async (tx) => {
    const { s } = await loadSettings(tx, ctx.orgId);
    return { maintenanceReminderMonths: s.maintenanceReminderMonths, quoteFollowUpDays: s.quoteFollowUpDays, unpaidReminderDays: s.unpaidReminderDays, templates: (s.messageTemplates ?? {}) as Record<string, string> };
  });
}

export async function updateOpportunitySettings(ctx: Ctx, input: OpportunitySettingsInput): Promise<void> {
  assertCan(ctx, "relances.envoyer");
  await withTenant(ctx.orgId, async (tx) => {
    await loadSettings(tx, ctx.orgId);
    const templates = Object.fromEntries(Object.entries(input.templates).filter(([, v]) => v && v.trim()));
    await tx
      .update(companySettings)
      .set({ maintenanceReminderMonths: input.maintenanceReminderMonths, quoteFollowUpDays: input.quoteFollowUpDays, unpaidReminderDays: input.unpaidReminderDays, messageTemplates: templates })
      .where(eq(companySettings.orgId, ctx.orgId));
  });
}

export function isOpportunityError(err: unknown): err is OpportunityError {
  return err instanceof OpportunityError;
}
