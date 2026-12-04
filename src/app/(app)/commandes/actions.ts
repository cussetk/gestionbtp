"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { purchaseOrderDraftInput, receiptInput } from "@/lib/validation";
import { NotFoundError } from "@/server/clients";
import {
  cancelOrder,
  createOrdersFromDocument,
  createOrderShareLink,
  deleteOrderDraft,
  isPurchaseError,
  receiveOrder,
  saveOrderDraft,
  sendOrder,
  supplierCatalog,
} from "@/server/purchases";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function ctx() {
  return toCtx(await requireActiveSession());
}

function known(err: unknown): { ok: false; error: string } | null {
  if (isPurchaseError(err) || err instanceof NotFoundError || err instanceof ForbiddenError) return { ok: false, error: err.message };
  return null;
}

function refresh(id?: string) {
  revalidatePath("/commandes");
  revalidatePath("/stock");
  if (id) revalidatePath(`/commandes/${id}`);
}

export async function saveOrderAction(input: unknown): Promise<Result<{ id: string }>> {
  const c = await ctx();
  const parsed = purchaseOrderDraftInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Vérifiez les lignes" };
  try {
    const { id } = await saveOrderDraft(c, parsed.data);
    refresh(id);
    return { ok: true, id };
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
}

export async function sendOrderAction(id: string): Promise<Result<{ number: string }>> {
  const c = await ctx();
  try {
    const { number } = await sendOrder(c, id);
    refresh(id);
    return { ok: true, number };
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
}

export async function orderShareLinkAction(id: string): Promise<Result<{ url: string }>> {
  const c = await ctx();
  try {
    const { token } = await createOrderShareLink(c, id);
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
    return { ok: true, url: `${proto}://${host}/bc/${token}` };
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
}

export async function receiveOrderAction(input: unknown): Promise<Result> {
  const c = await ctx();
  const parsed = receiptInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Quantités ou numéros de série invalides" };
  try {
    await receiveOrder(c, parsed.data);
    refresh(parsed.data.orderId);
    return { ok: true };
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
}

export async function cancelOrderAction(form: FormData) {
  const c = await ctx();
  const id = String(form.get("id"));
  await cancelOrder(c, id);
  refresh(id);
}

export async function deleteOrderAction(form: FormData) {
  const c = await ctx();
  await deleteOrderDraft(c, String(form.get("id")));
  refresh();
  redirect("/commandes");
}

export type OrderFromDocState = { ok: boolean; error?: string } | null;

/** Commande en un clic depuis un devis : redirige vers le bon créé, ou la liste s'il y en a plusieurs. */
export async function ordersFromDocumentAction(_prev: OrderFromDocState, form: FormData): Promise<OrderFromDocState> {
  const c = await ctx();
  const documentId = String(form.get("documentId"));
  let res;
  try {
    res = await createOrdersFromDocument(c, documentId, { onlyMissing: form.get("onlyMissing") === "on" });
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
  refresh();
  revalidatePath(`/documents/${documentId}`);
  redirect(res.created.length === 1 ? `/commandes/${res.created[0].id}` : `/commandes?devis=${documentId}`);
}

export async function searchSupplierCatalogAction(supplierId: string | null, q: string) {
  const c = await ctx();
  return supplierCatalog(c, supplierId, q.slice(0, 100));
}
