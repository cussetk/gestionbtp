"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { fieldErrors, formToObject, purchaseInvoiceInput } from "@/lib/validation";
import { NotFoundError } from "@/server/clients";
import { deletePurchaseInvoice, isPurchaseError, savePurchaseInvoice, setPurchaseInvoicePaid } from "@/server/purchases";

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
  if (parsed.data.purchaseOrderId) revalidatePath(`/commandes/${parsed.data.purchaseOrderId}`);
  redirect(`/factures-achat/${id}`);
}

export async function markPaidAction(form: FormData) {
  const c = await ctx();
  const id = String(form.get("id"));
  const paidOn = String(form.get("paidOn") ?? "");
  const method = String(form.get("method") ?? "virement") as "virement";
  await setPurchaseInvoicePaid(c, id, form.get("unpay") ? null : { paidOn, method });
  revalidatePath(`/factures-achat/${id}`);
  revalidatePath("/factures-achat");
}

export async function deletePurchaseInvoiceAction(form: FormData) {
  const c = await ctx();
  await deletePurchaseInvoice(c, String(form.get("id")));
  revalidatePath("/factures-achat");
  redirect("/factures-achat");
}
