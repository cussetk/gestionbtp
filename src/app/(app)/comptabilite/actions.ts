"use server";

import { revalidatePath } from "next/cache";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { accountingSettingsInput, fieldErrors } from "@/lib/validation";
import { NotFoundError } from "@/server/clients";
import { setBankChecked, updateAccountingSettings } from "@/server/accounting";

export async function toggleBankCheckAction(kind: string, id: string, checked: boolean): Promise<{ ok: boolean; error?: string }> {
  const c = toCtx(await requireActiveSession());
  if ((kind !== "client" && kind !== "fournisseur") || !/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Règlement invalide" };
  try {
    await setBankChecked(c, kind, id, checked);
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof ForbiddenError) return { ok: false, error: err.message };
    throw err;
  }
  revalidatePath("/comptabilite");
  return { ok: true };
}

export type PlanState = { errors?: Record<string, string>; ok?: string; at?: number };

/** Champs du formulaire : « a.clients », « p.materiel », « j.sales.code », « v.850 »… */
export async function saveAccountingSettingsAction(_prev: PlanState, form: FormData): Promise<PlanState> {
  const c = toCtx(await requireActiveSession());
  const raw: { fiscalYearStartMonth: string; accounts: Record<string, unknown>; vatByRate: Record<string, string>; journals: Record<string, Record<string, string>> } = {
    fiscalYearStartMonth: String(form.get("fiscalYearStartMonth") ?? "1"),
    accounts: { purchases: {} },
    vatByRate: {},
    journals: {},
  };
  for (const [k, v] of form.entries()) {
    if (typeof v !== "string") continue;
    const [scope, a, b] = k.split(".");
    if (scope === "a") raw.accounts[a] = v;
    else if (scope === "p") (raw.accounts.purchases as Record<string, string>)[a] = v;
    else if (scope === "v") raw.vatByRate[a] = v;
    else if (scope === "j") raw.journals[a] = { ...(raw.journals[a] ?? {}), [b]: v };
  }
  const parsed = accountingSettingsInput.safeParse(raw);
  if (!parsed.success) {
    const errs = fieldErrors(parsed.error);
    // Noms de champs du formulaire (accounts.purchases.materiel → p.materiel…).
    const mapped = Object.fromEntries(
      Object.entries(errs).map(([k, v]) => [
        k.replace(/^accounts\.purchases\./, "p.").replace(/^accounts\./, "a.").replace(/^vatByRate\./, "v.").replace(/^journals\./, "j."),
        v,
      ]),
    );
    return { errors: { ...mapped, _form: "Vérifiez les champs signalés." } };
  }
  try {
    await updateAccountingSettings(c, parsed.data);
  } catch (err) {
    if (err instanceof ForbiddenError) return { errors: { _form: err.message } };
    throw err;
  }
  revalidatePath("/comptabilite");
  return { ok: "Plan comptable enregistré", at: Date.now() };
}
