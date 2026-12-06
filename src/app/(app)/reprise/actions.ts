"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { MAX_HISTORY_DOCS, type HistorySummary } from "@/lib/history-import";
import { NotFoundError } from "@/server/clients";
import { abandonHistoryImport, applyHistoryImport, cancelHistoryImport, createHistoryDraft, HistoryImportError } from "@/server/history-import";

async function ctx() {
  return toCtx(await requireActiveSession());
}

function known(err: unknown): string | null {
  if (err instanceof NotFoundError || err instanceof ForbiddenError || err instanceof HistoryImportError) return err.message;
  return null;
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const cents = z.number().int().min(-1_000_000_000).max(1_000_000_000);
const shortText = (max: number) => z.string().max(max).nullable();

const lineInput = z.object({
  designation: z.string().min(1).max(500),
  quantityX1000: z.number().int().min(-100_000_000).max(100_000_000),
  unit: z.string().max(20),
  unitPriceCents: cents,
  totalHtCents: cents,
  taxRateBp: z.number().int().min(0).max(10000).nullable(),
});

const docInput = z.object({
  key: z.string().max(20),
  type: z.enum(["devis", "facture", "avoir"]),
  number: z.string().min(1).max(60),
  issueDate: isoDate,
  dueDate: isoDate.nullable(),
  validUntil: isoDate.nullable(),
  subject: shortText(200),
  client: z.object({
    ref: shortText(60),
    name: z.string().min(1).max(200),
    email: shortText(200),
    phone: shortText(40),
    addressLine1: shortText(200),
    postalCode: shortText(10),
    city: shortText(100),
  }),
  totalHtCents: cents,
  totalTaxCents: cents,
  totalTtcCents: cents.refine((v) => v > 0),
  paidCents: cents,
  paidAssumed: z.boolean(),
  quoteState: z.enum(["en_attente", "accepte", "refuse", "facture"]).nullable(),
  autoClosed: z.boolean(),
  lines: z.array(lineInput).max(500),
  sourceLine: z.number().int(),
  warnings: z.array(z.string().max(300)).max(10),
});

const draftInput = z.object({
  source: z.string().min(1).max(40),
  fileName: z.string().max(200).nullable(),
  docs: z.array(docInput).max(MAX_HISTORY_DOCS, { error: `${MAX_HISTORY_DOCS} documents au maximum par import : exportez une année à la fois.` }),
  skipped: z.array(z.object({ line: z.number().int(), reason: z.string().max(300) })).max(5000),
});

/** Documents lus dans le fichier (dans le navigateur) → brouillon à relire. */
export async function createHistoryDraftAction(input: unknown): Promise<{ ok: false; error: string }> {
  const c = await ctx();
  const parsed = draftInput.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: issue?.message && !issue.message.startsWith("Invalid") ? issue.message : "Certaines lignes du fichier sont illisibles : vérifiez les colonnes choisies." };
  }
  let id: string;
  try {
    id = (await createHistoryDraft(c, parsed.data)).id;
  } catch (err) {
    const msg = known(err);
    if (msg) return { ok: false, error: msg };
    throw err;
  }
  redirect(`/reprise/${id}`);
}

const applyInput = z.object({
  importId: z.uuid(),
  docs: z.array(z.string().max(20)).max(MAX_HISTORY_DOCS),
  newClients: z.array(z.string().max(300)).max(MAX_HISTORY_DOCS),
  equipments: z.array(z.string().max(20)).max(20000),
  contracts: z
    .array(z.object({ key: z.string().max(20), visitEveryMonths: z.number().int().min(1).max(60), nextVisitOn: isoDate }))
    .max(MAX_HISTORY_DOCS),
});

export async function applyHistoryAction(input: unknown): Promise<{ ok: true; summary: HistorySummary } | { ok: false; error: string }> {
  const c = await ctx();
  const parsed = applyInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choix invalides : rechargez la page." };
  try {
    const summary = await applyHistoryImport(c, parsed.data);
    revalidatePath("/", "layout");
    return { ok: true, summary };
  } catch (err) {
    const msg = known(err);
    if (msg) return { ok: false, error: msg };
    throw err;
  }
}

export async function abandonHistoryAction(form: FormData) {
  const c = await ctx();
  try {
    await abandonHistoryImport(c, String(form.get("id")));
  } catch (err) {
    if (!(err instanceof HistoryImportError)) throw err;
  }
  redirect("/reprise");
}

export async function cancelHistoryAction(_prev: { error?: string }, form: FormData): Promise<{ error?: string }> {
  const c = await ctx();
  const id = String(form.get("id"));
  try {
    await cancelHistoryImport(c, id);
  } catch (err) {
    const msg = known(err);
    if (msg) return { error: msg };
    throw err;
  }
  revalidatePath("/", "layout");
  redirect(`/reprise/${id}`);
}
