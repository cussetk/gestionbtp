"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { clientInput, documentDraftInput, fieldErrors, formToObject, paymentRecordInput, signatureInput } from "@/lib/validation";
import { createClient, NotFoundError } from "@/server/clients";
import {
  acceptQuote,
  addPayment,
  cancelQuote,
  clientForEditor,
  createCreditNote,
  createQuoteVersion,
  createDeposit,
  createInvoiceFromQuote,
  createShareLink,
  deleteDraft,
  DocumentError,
  duplicateDocument,
  finalizeDocument,
  refuseQuote,
  reopenQuote,
  setVariantLabel,
  cancelPayment,
  saveDraft,
  searchCatalogForDocument,
  searchClientsForDocument,
} from "@/server/documents";

async function ctx() {
  return toCtx(await requireActiveSession());
}

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string; details?: string[] };

function known(err: unknown): { ok: false; error: string; details?: string[] } | null {
  if (err instanceof DocumentError) return { ok: false, error: err.message, details: err.details };
  if (err instanceof NotFoundError || err instanceof ForbiddenError) return { ok: false, error: err.message };
  return null;
}

function refresh(id?: string) {
  revalidatePath("/devis");
  revalidatePath("/factures");
  if (id) revalidatePath(`/documents/${id}`);
}

export async function saveDraftAction(input: unknown): Promise<Result<{ id: string }>> {
  const c = await ctx();
  const parsed = documentDraftInput.safeParse(input);
  if (!parsed.success) {
    const errs = fieldErrors(parsed.error);
    return { ok: false, error: errs.clientId ?? "Vérifiez les lignes : quantités, prix et désignations.", details: Object.values(errs).slice(0, 5) };
  }
  try {
    const { id } = await saveDraft(c, parsed.data);
    refresh(id);
    return { ok: true, id };
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
}

export async function finalizeAction(id: string): Promise<Result<{ number: string }>> {
  const c = await ctx();
  try {
    const { number } = await finalizeDocument(c, id);
    refresh(id);
    return { ok: true, number };
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
}

export async function deleteDraftAction(form: FormData) {
  const c = await ctx();
  const { type } = await deleteDraft(c, String(form.get("id")));
  refresh();
  redirect(type === "devis" ? "/devis" : "/factures");
}

export async function refuseAction(form: FormData) {
  const c = await ctx();
  const id = String(form.get("id"));
  await refuseQuote(c, id);
  refresh(id);
}

export async function acceptOnSiteAction(id: string, input: unknown): Promise<Result> {
  const c = await ctx();
  const parsed = signatureInput.extend({ via: z.enum(["sur_place", "papier"]) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Signature invalide" };
  const { signerName, image, attestation, via } = parsed.data;
  if (via === "sur_place" && !image) return { ok: false, error: "Faites signer le client dans le cadre." };
  try {
    await acceptQuote(c, id, {
      signerName,
      image: image ? Buffer.from(image.split(",")[1], "base64") : null,
      attestation,
      via,
    });
    refresh(id);
    return { ok: true };
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
}

/** Lien à envoyer au client (consultation, signature du devis, téléchargement du PDF). */
export async function shareLinkAction(id: string): Promise<Result<{ url: string }>> {
  const c = await ctx();
  try {
    const { token } = await createShareLink(c, id);
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
    return { ok: true, url: `${proto}://${host}/d/${token}` };
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
}

export type ChainResult = { ok: boolean; error?: string };

async function chain(fn: () => Promise<{ id: string }>): Promise<ChainResult> {
  let id: string;
  try {
    id = (await fn()).id;
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
  refresh(id);
  redirect(`/documents/${id}`);
}

export async function createDepositAction(_prev: ChainResult | null, form: FormData): Promise<ChainResult> {
  const c = await ctx();
  const percent = Number(String(form.get("percent") ?? "").replace(",", "."));
  return chain(() => createDeposit(c, String(form.get("id")), Math.round(percent)));
}

export async function createInvoiceAction(_prev: ChainResult | null, form: FormData): Promise<ChainResult> {
  const c = await ctx();
  return chain(() => createInvoiceFromQuote(c, String(form.get("id"))));
}

export async function createCreditNoteAction(_prev: ChainResult | null, form: FormData): Promise<ChainResult> {
  const c = await ctx();
  return chain(() => createCreditNote(c, String(form.get("id"))));
}

export async function duplicateAction(_prev: ChainResult | null, form: FormData): Promise<ChainResult> {
  const c = await ctx();
  return chain(() => duplicateDocument(c, String(form.get("id"))));
}

export async function createVersionAction(_prev: ChainResult | null, form: FormData): Promise<ChainResult> {
  const c = await ctx();
  return chain(() => createQuoteVersion(c, String(form.get("id"))));
}

/** Annuler (sans suite) ou rouvrir un devis : le résultat s'affiche sous le bouton. */
export async function quoteStatusAction(_prev: ChainResult | null, form: FormData): Promise<ChainResult> {
  const c = await ctx();
  const id = String(form.get("id"));
  try {
    if (form.get("op") === "rouvrir") await reopenQuote(c, id);
    else await cancelQuote(c, id);
  } catch (err) {
    const k = known(err);
    if (k) return { ok: false, error: k.error };
    throw err;
  }
  refresh(id);
  revalidatePath("/pipeline");
  return { ok: true };
}

export async function variantLabelAction(_prev: ChainResult | null, form: FormData): Promise<ChainResult> {
  const c = await ctx();
  const id = String(form.get("id"));
  try {
    await setVariantLabel(c, id, String(form.get("label") ?? ""));
  } catch (err) {
    const k = known(err);
    if (k) return { ok: false, error: k.error };
    throw err;
  }
  refresh(id);
  return { ok: true };
}

export type PaymentState = { errors?: Record<string, string>; values?: Record<string, string>; ok?: string; at?: number };

export async function addPaymentAction(_prev: PaymentState, form: FormData): Promise<PaymentState> {
  const c = await ctx();
  const values = formToObject(form);
  const parsed = paymentRecordInput.safeParse(values);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };
  try {
    await addPayment(c, parsed.data);
  } catch (err) {
    const k = known(err);
    if (k) return { errors: { _form: k.error }, values };
    throw err;
  }
  refresh(parsed.data.documentId);
  return { ok: "Règlement enregistré", at: Date.now() };
}

export async function cancelPaymentAction(form: FormData) {
  const c = await ctx();
  try {
    const { documentId } = await cancelPayment(c, String(form.get("id")), String(form.get("reason") ?? ""));
    refresh(documentId);
  } catch (err) {
    if (err instanceof DocumentError || err instanceof NotFoundError) return;
    throw err;
  }
}

export async function searchCatalogAction(q: string) {
  const c = await ctx();
  return searchCatalogForDocument(c, q.slice(0, 100));
}

export type QuickClientResult =
  | { ok: true; client: NonNullable<Awaited<ReturnType<typeof clientForEditor>>> }
  | { ok: false; errors: Record<string, string> };

/** Création rapide d'un client depuis l'éditeur de devis (sans quitter le devis). */
export async function quickClientAction(input: Record<string, string>): Promise<QuickClientResult> {
  const c = await ctx();
  const parsed = clientInput.safeParse({ ...input, id: crypto.randomUUID() });
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  try {
    const { id } = await createClient(c, parsed.data);
    const client = await clientForEditor(c, id);
    if (!client) return { ok: false, errors: { _form: "Client introuvable après création." } };
    revalidatePath("/clients");
    return { ok: true, client };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, errors: { _form: "Vous n'avez pas le droit de créer un client." } };
    throw err;
  }
}

export async function searchClientsAction(q: string) {
  const c = await ctx();
  return searchClientsForDocument(c, q.slice(0, 100));
}
