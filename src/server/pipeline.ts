/**
 * Pipeline des devis (CRM léger) : chaque devis dans sa colonne, avec son suivi commercial
 * (prochaine action et note). Aucune donnée en plus : c'est une vue des devis existants.
 */
import { and, desc, eq, gte, isNull, or, sql } from "drizzle-orm";
import { withTenant } from "@/db";
import { clients, documents, organizations } from "@/db/schema";
import { assertCan, can } from "@/lib/permissions";
import { addDays, localDate } from "@/lib/dates";
import type { FollowUpInput } from "@/lib/validation";
import { NotFoundError, type Ctx } from "./clients";

export const STAGES = [
  { key: "a_valider", label: "À valider", hint: "Brouillons pas encore envoyés" },
  { key: "envoye", label: "Envoyés", hint: "En attente de la signature du client" },
  { key: "expire", label: "Expirés", hint: "Validité dépassée sans réponse" },
  { key: "signe", label: "Signés à facturer", hint: "Acceptés, facture finale à émettre" },
  { key: "facture", label: "Facturés", hint: "Ces 90 derniers jours" },
  { key: "perdu", label: "Refusés", hint: "Ces 90 derniers jours" },
] as const;
export type Stage = (typeof STAGES)[number]["key"];

export type PipelineCard = {
  id: string;
  number: string | null;
  subject: string | null;
  clientId: string;
  clientName: string;
  htCents: number;
  issueDate: string | null;
  validUntil: string | null;
  createdOn: string;
  respondedOn: string | null;
  followUpOn: string | null;
  followUpNote: string | null;
  stage: Stage;
  /** Jours depuis l'envoi (ou la création pour un brouillon). */
  ageDays: number;
  /** Versions du même devis (Panasonic / Midea…) : une seule carte, une seule affaire. */
  versions: { id: string; number: string | null; label: string | null; htCents: number }[];
};

function days(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

export async function getPipeline(ctx: Ctx) {
  assertCan(ctx, "devis.voir");
  return withTenant(ctx.orgId, async (tx) => {
    const [org] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    const tz = org?.tz ?? "Europe/Paris";
    const today = localDate(tz);
    const since = addDays(today, -90);
    const rows = await tx
      .select({
        id: documents.id,
        status: documents.status,
        number: documents.number,
        subject: documents.subject,
        clientId: documents.clientId,
        clientName: clients.displayName,
        htCents: documents.totalHtCents,
        issueDate: documents.issueDate,
        validUntil: documents.validUntil,
        createdAt: documents.createdAt,
        respondedAt: documents.respondedAt,
        followUpOn: documents.followUpOn,
        followUpNote: documents.followUpNote,
        variantGroupId: documents.variantGroupId,
        variantLabel: documents.variantLabel,
        invoicedOn: sql<string | null>`coalesce((select max(f.issue_date)::text from documents f where f.source_id = "documents"."id" and f.type = 'facture' and f.status <> 'brouillon' and f.deleted_at is null), case when "documents"."imported_invoiced" then "documents"."issue_date"::text end)`,
      })
      .from(documents)
      .innerJoin(clients, eq(clients.id, documents.clientId))
      .where(
        and(
          isNull(documents.deletedAt),
          eq(documents.type, "devis"),
          // Devis annulés (sans suite, versions non retenues) : hors pipeline.
          sql`${documents.status} <> 'annule'`,
          // Les dossiers clos ne restent visibles que 90 jours.
          or(sql`${documents.status} in ('brouillon', 'finalise')`, gte(documents.issueDate, since), sql`${documents.status} = 'accepte'`),
        ),
      )
      .orderBy(desc(documents.createdAt))
      .limit(500);

    type Row = (typeof rows)[number];
    const stageOf = (r: Row): Stage | null => {
      if (r.status === "brouillon") return "a_valider";
      if (r.status === "refuse") return "perdu";
      if (r.status === "accepte") {
        if (r.invoicedOn) return r.invoicedOn < since ? null : "facture";
        return "signe";
      }
      return r.validUntil && r.validUntil < today ? "expire" : "envoye";
    };
    // Une affaire = un devis, ou toutes ses versions. Carte : la version signée, sinon la plus avancée.
    const RANK: Record<Stage, number> = { facture: 6, signe: 5, envoye: 4, expire: 3, a_valider: 2, perdu: 1 };
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      const key = r.variantGroupId ?? r.id;
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }

    const cards: PipelineCard[] = [];
    for (const members of groups.values()) {
      const staged = members.map((m) => ({ m, stage: stageOf(m) }));
      if (staged.some((x) => x.stage === null)) continue; // facturé il y a plus de 90 jours
      staged.sort((a, b) => RANK[b.stage!] - RANK[a.stage!] || b.m.htCents - a.m.htCents);
      const { m: r, stage } = staged[0];
      const createdOn = localDate(tz, r.createdAt);
      const issued = members.map((m) => m.issueDate).filter((x): x is string => !!x).sort()[0] ?? null;
      cards.push({
        id: r.id,
        number: r.number,
        subject: r.subject,
        clientId: r.clientId,
        clientName: r.clientName,
        htCents: r.htCents,
        issueDate: issued ?? r.issueDate,
        validUntil: r.validUntil,
        createdOn,
        respondedOn: r.respondedAt ? localDate(tz, r.respondedAt) : null,
        followUpOn: r.followUpOn,
        followUpNote: r.followUpNote,
        stage: stage!,
        ageDays: days(issued ?? createdOn, today),
        versions:
          members.length > 1
            ? [...members]
                .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
                .map((m) => ({ id: m.id, number: m.number, label: m.variantLabel, htCents: m.htCents }))
            : [],
      });
    }
    cards.sort((a, b) => (b.createdOn < a.createdOn ? -1 : b.createdOn > a.createdOn ? 1 : 0));

    // Indicateurs sur 90 jours : devis émis, signés, délai moyen de signature.
    const issued = cards.filter((c) => c.issueDate && c.issueDate >= since);
    const signed = issued.filter((c) => c.stage === "signe" || c.stage === "facture");
    const delays = signed.filter((c) => c.respondedOn && c.issueDate).map((c) => days(c.issueDate!, c.respondedOn!));
    const sum = (list: PipelineCard[]) => list.reduce((s, c) => s + c.htCents, 0);
    const open = cards.filter((c) => c.stage === "envoye");
    return {
      today,
      cards,
      canEdit: can(ctx, "devis.modifier") || can(ctx, "devis.envoyer"),
      stats: {
        openCount: open.length,
        openHtCents: sum(open),
        signRate: issued.length ? signed.length / issued.length : null,
        issuedCount: issued.length,
        signedHtCents: sum(signed),
        averageDelayDays: delays.length ? Math.round(delays.reduce((a, b) => a + b, 0) / delays.length) : null,
        followUpsDue: cards.filter((c) => c.followUpOn && c.followUpOn <= today && (c.stage === "envoye" || c.stage === "expire" || c.stage === "a_valider")).length,
      },
    };
  });
}

export type Pipeline = Awaited<ReturnType<typeof getPipeline>>;

export async function updateFollowUp(ctx: Ctx, input: FollowUpInput): Promise<void> {
  if (!can(ctx, "devis.modifier")) assertCan(ctx, "devis.envoyer");
  await withTenant(ctx.orgId, async (tx) => {
    const updated = await tx
      .update(documents)
      .set({ followUpOn: input.on, followUpNote: input.note })
      .where(and(eq(documents.id, input.id), eq(documents.type, "devis"), isNull(documents.deletedAt)))
      .returning({ id: documents.id });
    if (!updated.length) throw new NotFoundError("Devis introuvable");
  });
}
