"use server";

import { revalidatePath } from "next/cache";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { fieldErrors, formToObject, stockAdjustInput, stockIssueInput } from "@/lib/validation";
import { NotFoundError } from "@/server/clients";
import { addSerials, adjustStock, issueStockForDocument, retireSerial, StockError } from "@/server/stock";

export type StockFormState = { errors?: Record<string, string>; ok?: string; at?: number };

async function ctx() {
  return toCtx(await requireActiveSession());
}

function known(err: unknown) {
  return err instanceof StockError || err instanceof NotFoundError || err instanceof ForbiddenError ? err.message : null;
}

export async function adjustStockAction(_prev: StockFormState, form: FormData): Promise<StockFormState> {
  const c = await ctx();
  const parsed = stockAdjustInput.safeParse(formToObject(form));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  try {
    const { quantityX1000 } = await adjustStock(c, parsed.data);
    revalidatePath("/stock");
    revalidatePath(`/catalogue/${parsed.data.itemId}`);
    return { ok: `Stock mis à jour : ${(quantityX1000 / 1000).toLocaleString("fr-FR")}`, at: Date.now() };
  } catch (err) {
    const k = known(err);
    if (k) return { errors: { _form: k } };
    throw err;
  }
}

export async function addSerialsAction(_prev: StockFormState, form: FormData): Promise<StockFormState> {
  const c = await ctx();
  const itemId = String(form.get("itemId"));
  const serials = String(form.get("serials") ?? "")
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (serials.length === 0) return { errors: { serials: "Saisissez au moins un numéro de série" } };
  try {
    const n = await addSerials(c, itemId, serials, String(form.get("note") ?? "") || null);
    revalidatePath("/stock");
    revalidatePath(`/catalogue/${itemId}`);
    return { ok: `${n} appareil${n > 1 ? "s" : ""} ajouté${n > 1 ? "s" : ""} au stock`, at: Date.now() };
  } catch (err) {
    const k = known(err);
    if (k) return { errors: { _form: k } };
    throw err;
  }
}

export async function retireSerialAction(form: FormData) {
  const c = await ctx();
  await retireSerial(c, String(form.get("id")), String(form.get("note") ?? "") || null);
  revalidatePath("/stock");
}

export async function issueStockAction(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const c = await ctx();
  const parsed = stockIssueInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Quantités invalides" };
  try {
    await issueStockForDocument(c, parsed.data);
  } catch (err) {
    const k = known(err);
    if (k) return { ok: false, error: k };
    throw err;
  }
  revalidatePath("/stock");
  revalidatePath(`/documents/${parsed.data.documentId}`);
  return { ok: true };
}
