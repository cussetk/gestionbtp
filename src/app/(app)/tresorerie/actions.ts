"use server";

import { revalidatePath } from "next/cache";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { cashBalanceInput, cashItemInput, fieldErrors, formToObject } from "@/lib/validation";
import { NotFoundError } from "@/server/clients";
import { deleteCashItem, markCashItemDone, saveCashItem, updateCashBalance } from "@/server/treasury";
import { cashEntryInput, clientReceiptInput } from "@/lib/validation";
import { addCashEntry, cancelCashEntry, recordClientReceipt } from "@/server/cash";
import { clientReceivables, DocumentError } from "@/server/documents";

export type TreasuryState = { errors?: Record<string, string>; ok?: string; at?: number; values?: Record<string, string> };

async function ctx() {
  return toCtx(await requireActiveSession());
}

function done(message: string): TreasuryState {
  revalidatePath("/tresorerie");
  revalidatePath("/tableau-de-bord");
  return { ok: message, at: Date.now() };
}

export async function updateCashBalanceAction(_prev: TreasuryState, form: FormData): Promise<TreasuryState> {
  const c = await ctx();
  const raw = formToObject(form);
  const parsed = cashBalanceInput.safeParse(raw);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values: { balance: String(raw.balance ?? ""), on: String(raw.on ?? "") } };
  await updateCashBalance(c, parsed.data);
  return done("Solde enregistré");
}

export async function saveCashItemAction(_prev: TreasuryState, form: FormData): Promise<TreasuryState> {
  const c = await ctx();
  const raw = formToObject(form);
  const parsed = cashItemInput.safeParse(raw);
  if (!parsed.success) {
    return { errors: fieldErrors(parsed.error), values: Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, String(v ?? "")])) };
  }
  await saveCashItem(c, { ...parsed.data, id: parsed.data.id ?? crypto.randomUUID() });
  return done(parsed.data.id ? "Prévision modifiée" : "Prévision ajoutée");
}

export async function cashItemAction(form: FormData): Promise<void> {
  const c = await ctx();
  const id = String(form.get("id") ?? "");
  const op = String(form.get("op") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  try {
    if (op === "delete") await deleteCashItem(c, id);
    else if (op === "done") await markCashItemDone(c, id);
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof ForbiddenError) return;
    throw err;
  }
  done("");
}

// ─── Encaissements et entrées hors vente ──────────────────────────────────


export async function receivablesAction(clientId: string) {
  const c = await ctx();
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return { invoices: [], quotes: [] };
  return clientReceivables(c, clientId);
}

export type ReceiptActionResult =
  | { ok: true; message: string; depositId: string | null }
  | { ok: false; error: string; draftId?: string | null };

export async function recordReceiptAction(input: unknown): Promise<ReceiptActionResult> {
  const c = await ctx();
  const parsed = clientReceiptInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Saisie invalide" };
  try {
    const r = await recordClientReceipt(c, parsed.data);
    revalidatePath("/tresorerie");
    revalidatePath("/factures");
    revalidatePath("/tableau-de-bord");
    const parts = [
      r.paidDocumentIds.length ? `${r.paidDocumentIds.length} facture${r.paidDocumentIds.length > 1 ? "s" : ""} réglée${r.paidDocumentIds.length > 1 ? "s" : ""}` : null,
      r.depositNumber ? `facture d'acompte ${r.depositNumber} émise et réglée` : null,
    ].filter(Boolean);
    return { ok: true, message: `Règlement enregistré : ${parts.join(", ")}.`, depositId: r.depositId };
  } catch (err) {
    if (err instanceof DocumentError) return { ok: false, error: err.message, draftId: err.draftId };
    if (err instanceof NotFoundError || err instanceof ForbiddenError) return { ok: false, error: err.message };
    throw err;
  }
}

export async function addCashEntryAction(_prev: TreasuryState, form: FormData): Promise<TreasuryState> {
  const c = await ctx();
  const values = formToObject(form);
  const parsed = cashEntryInput.safeParse(values);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values: values as Record<string, string> };
  await addCashEntry(c, parsed.data);
  return done("Entrée enregistrée");
}

export async function cancelCashEntryAction(_prev: TreasuryState, form: FormData): Promise<TreasuryState> {
  const c = await ctx();
  try {
    await cancelCashEntry(c, String(form.get("id")), String(form.get("reason") ?? ""));
  } catch (err) {
    if (err instanceof DocumentError || err instanceof NotFoundError) return { errors: { _form: err.message } };
    throw err;
  }
  return done("Entrée annulée");
}
