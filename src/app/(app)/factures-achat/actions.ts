"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { fieldErrors, formToObject, purchaseInvoiceInput } from "@/lib/validation";
import { NotFoundError } from "@/server/clients";
import { deletePurchaseInvoice, isPurchaseError, savePurchaseInvoice, setPurchaseInvoicePaid } from "@/server/purchases";
import { AiExtractError, extractReceipt, isAiEnabled, type ReceiptReading } from "@/server/ai-extract";
import { supplierOptions } from "@/server/suppliers";

export type InvoiceFormState = { errors?: Record<string, string>; values?: Record<string, string> };

async function ctx() {
  return toCtx(await requireActiveSession());
}

export async function savePurchaseInvoiceAction(_prev: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  const c = await ctx();
  const values = formToObject(form);
  const parsed = purchaseInvoiceInput.safeParse(values);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };
  const f = form.get("file");
  const file = f instanceof File && f.size > 0 ? { name: f.name, mime: f.type, data: Buffer.from(await f.arrayBuffer()) } : null;
  let id: string;
  try {
    id = (await savePurchaseInvoice(c, parsed.data, file)).id;
  } catch (err) {
    if (isPurchaseError(err) || err instanceof NotFoundError || err instanceof ForbiddenError) return { errors: { _form: err.message }, values };
    throw err;
  }
  revalidatePath("/factures-achat");
  revalidatePath("/tresorerie");
  if (parsed.data.purchaseOrderId) revalidatePath(`/commandes/${parsed.data.purchaseOrderId}`);
  redirect(form.get("back") === "tresorerie" ? "/tresorerie" : `/factures-achat/${id}`);
}

export type ReadReceiptResult = { ok: true; reading: ReceiptReading; supplierId: string | null } | { ok: false; error: string };

/** Lecture automatique d'un justificatif : propose des valeurs, n'enregistre rien. */
export async function readReceiptAction(form: FormData): Promise<ReadReceiptResult> {
  const c = await ctx();
  if (!isAiEnabled()) return { ok: false, error: "La lecture automatique n'est pas activée." };
  const f = form.get("file");
  if (!(f instanceof File) || f.size === 0) return { ok: false, error: "Ajoutez d'abord la photo ou le PDF." };
  try {
    const reading = await extractReceipt({ name: f.name, mime: f.type, data: Buffer.from(await f.arrayBuffer()) });
    const norm = (x: string) => x.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
    const options = await supplierOptions(c);
    const match = reading.supplier ? options.find((o) => norm(o.name) === norm(reading.supplier) || (norm(reading.supplier).length > 3 && norm(o.name).includes(norm(reading.supplier)))) : undefined;
    return { ok: true, reading, supplierId: match?.id ?? null };
  } catch (err) {
    if (err instanceof AiExtractError) return { ok: false, error: err.message };
    throw err;
  }
}

export type PaidState = { error?: string; at?: number };

export async function markPaidAction(_prev: PaidState, form: FormData): Promise<PaidState> {
  const c = await ctx();
  const id = String(form.get("id"));
  const paidOn = String(form.get("paidOn") ?? "");
  const method = String(form.get("method") ?? "virement") as "virement";
  try {
    await setPurchaseInvoicePaid(c, id, form.get("unpay") ? null : { paidOn, method }, String(form.get("reason") ?? ""));
  } catch (err) {
    if (isPurchaseError(err) || err instanceof NotFoundError) return { error: err.message, at: Date.now() };
    throw err;
  }
  revalidatePath(`/factures-achat/${id}`);
  revalidatePath("/factures-achat");
  revalidatePath("/tresorerie");
  return { at: Date.now() };
}

export async function deletePurchaseInvoiceAction(_prev: PaidState, form: FormData): Promise<PaidState> {
  const c = await ctx();
  try {
    await deletePurchaseInvoice(c, String(form.get("id")));
  } catch (err) {
    if (isPurchaseError(err)) return { error: err.message, at: Date.now() };
    throw err;
  }
  revalidatePath("/factures-achat");
  redirect("/factures-achat");
}
