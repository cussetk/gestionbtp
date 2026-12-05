"use server";

import { revalidatePath } from "next/cache";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { cashBalanceInput, cashItemInput, fieldErrors, formToObject } from "@/lib/validation";
import { NotFoundError } from "@/server/clients";
import { deleteCashItem, markCashItemDone, saveCashItem, updateCashBalance } from "@/server/treasury";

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
