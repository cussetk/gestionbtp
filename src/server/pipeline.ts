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
        invoicedOn: sql<string | null>`coalesce((select max(f.issue_date)::text from documents f where f.source_id = "documents"."id" and f.type = 'facture' and f.status <> 'brouillon' and f.deleted_at is null), case when "documents"."imported_invoiced" then "documents"."issue_date"::text end)`,
      })
      .from(documents)
      .innerJoin(clients, eq(clients.id, documents.clientId))
      .where(
        and(
          isNull(documents.deletedAt),
          eq(documents.type, "devis"),
          // Les dossiers clos ne restent visibles que 90 jours.
          or(sql`${documents.status} in ('brouillon', 'finalise')`, gte(documents.issueDate, since), sql`${documents.status} = 'accepte'`),
        ),
      )
      .orderBy(desc(documents.createdAt))
      .limit(500);

    const cards: PipelineCard[] = [];
    for (const r of rows) {
      let stage: Stage;
      if (r.status === "brouillon") stage = "a_valider";
      else if (r.status === "refuse") stage = "perdu";
      else if (r.status === "accepte") {
        if (r.invoicedOn) {
          if (r.invoicedOn < since) continue;
          stage = "facture";
        } else stage = "signe";
      } else stage = r.validUntil && r.validUntil < today ? "expire" : "envoye";
      const createdOn = localDate(tz, r.createdAt);
      cards.push({
        id: r.id,
        number: r.number,
        subject: r.subject,
        clientId: r.clientId,
        clientName: r.clientName,
        htCents: r.htCents,
        issueDate: r.issueDate,
        validUntil: r.validUntil,
        createdOn,
        respondedOn: r.respondedAt ? localDate(tz, r.respondedAt) : null,
        followUpOn: r.followUpOn,
        followUpNote: r.followUpNote,
        stage,
        ageDays: days(r.issueDate ?? createdOn, today),
      });
    }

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
