"use server";

import { revalidatePath } from "next/cache";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { cylinderInput, cylinderReturnInput, cylinderWeighInput, fieldErrors, fluidSettingsInput, formToObject } from "@/lib/validation";
import { NotFoundError } from "@/server/clients";
import { closeCylinder, FluidError, saveCylinder, updateFluidSettings, weighCylinder } from "@/server/fluids";

export type FluidFormState = { errors?: Record<string, string>; ok?: string; at?: number };

async function ctx() {
  return toCtx(await requireActiveSession());
}

function known(err: unknown) {
  return err instanceof FluidError || err instanceof NotFoundError || err instanceof ForbiddenError ? err.message : null;
}

async function guard(fn: () => Promise<string>): Promise<FluidFormState> {
  try {
    const ok = await fn();
    revalidatePath("/fluides");
    return { ok, at: Date.now() };
  } catch (err) {
    const k = known(err);
    if (k) return { errors: { _form: k } };
    throw err;
  }
}

export async function saveCylinderAction(_prev: FluidFormState, form: FormData): Promise<FluidFormState> {
  const c = await ctx();
  const raw = formToObject(form);
  const parsed = cylinderInput.safeParse(raw);
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  return guard(async () => {
    await saveCylinder(c, { ...parsed.data, id: raw.id || crypto.randomUUID() });
    return `Bouteille ${parsed.data.identifier} enregistrée`;
  });
}

export async function weighCylinderAction(_prev: FluidFormState, form: FormData): Promise<FluidFormState> {
  const c = await ctx();
  const parsed = cylinderWeighInput.safeParse(formToObject(form));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  return guard(async () => {
    const { deltaGrams } = await weighCylinder(c, parsed.data);
    return deltaGrams === 0 ? "Contenu confirmé" : `Écart de ${(deltaGrams / 1000).toLocaleString("fr-FR")} kg enregistré au registre`;
  });
}

export async function closeCylinderAction(_prev: FluidFormState, form: FormData): Promise<FluidFormState> {
  const c = await ctx();
  const parsed = cylinderReturnInput.safeParse(formToObject(form));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  return guard(async () => {
    await closeCylinder(c, parsed.data);
    return parsed.data.status === "rendue" ? "Bouteille rendue au distributeur" : "Bouteille vide";
  });
}

export async function updateFluidSettingsAction(_prev: FluidFormState, form: FormData): Promise<FluidFormState> {
  const c = await ctx();
  const parsed = fluidSettingsInput.safeParse(formToObject(form));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  return guard(async () => {
    await updateFluidSettings(c, parsed.data);
    revalidatePath("/reglages/entreprise");
    return "Réglages fluides enregistrés";
  });
}
