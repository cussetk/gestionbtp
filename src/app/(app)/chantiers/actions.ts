"use server";

import { revalidatePath } from "next/cache";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { costRatesInput, fieldErrors, formToObject, jobCostInput } from "@/lib/validation";
import { NotFoundError } from "@/server/clients";
import { addJobCost, deleteJobCost, isJobError, updateCostRates } from "@/server/jobs";

export type JobFormState = { errors?: Record<string, string>; ok?: string; at?: number };

async function ctx() {
  return toCtx(await requireActiveSession());
}

function known(err: unknown) {
  return isJobError(err) || err instanceof NotFoundError || err instanceof ForbiddenError ? err.message : null;
}

export async function addJobCostAction(_prev: JobFormState, form: FormData): Promise<JobFormState> {
  const c = await ctx();
  const raw = formToObject(form);
  const parsed = jobCostInput.safeParse({ ...raw, id: crypto.randomUUID() });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  try {
    await addJobCost(c, parsed.data);
  } catch (err) {
    const k = known(err);
    if (k) return { errors: { _form: k } };
    throw err;
  }
  revalidatePath(`/chantiers/${parsed.data.documentId}`);
  revalidatePath("/chantiers");
  return { ok: "Coût ajouté", at: Date.now() };
}

export async function deleteJobCostAction(form: FormData) {
  const c = await ctx();
  const { documentId } = await deleteJobCost(c, String(form.get("id")));
  revalidatePath(`/chantiers/${documentId}`);
  revalidatePath("/chantiers");
}

export async function updateCostRatesAction(_prev: JobFormState, form: FormData): Promise<JobFormState> {
  const c = await ctx();
  const raw = formToObject(form);
  const members = Object.entries(raw)
    .filter(([k]) => k.startsWith("member:"))
    .map(([k, v]) => ({ userId: k.slice(7), cost: v }));
  const parsed = costRatesInput.safeParse({ labourHourCost: raw.labourHourCost, members });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  try {
    await updateCostRates(c, parsed.data);
  } catch (err) {
    const k = known(err);
    if (k) return { errors: { _form: k } };
    throw err;
  }
  revalidatePath("/chantiers", "layout");
  return { ok: "Coûts horaires enregistrés", at: Date.now() };
}
