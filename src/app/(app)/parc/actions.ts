"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { equipmentInput, fieldErrors, formToObject } from "@/lib/validation";
import { listClients, getClient, NotFoundError } from "@/server/clients";
import { EquipmentError, renewQrToken, saveEquipment, setEquipmentStatus } from "@/server/equipments";
import { linkEquipment } from "@/server/interventions";

export type EquipmentFormState = { errors?: Record<string, string>; ok?: boolean; id?: string };

async function ctx() {
  return toCtx(await requireActiveSession());
}

function known(err: unknown) {
  return err instanceof EquipmentError || err instanceof NotFoundError || err instanceof ForbiddenError ? err.message : null;
}

/**
 * Création / modification d'un équipement. `interventionId` : créé sur place pendant une
 * intervention, il y est rattaché et on reste sur l'intervention.
 */
export async function saveEquipmentAction(_prev: EquipmentFormState, form: FormData): Promise<EquipmentFormState> {
  const c = await ctx();
  const raw = formToObject(form);
  const parsed = equipmentInput.safeParse(raw);
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const id = raw.id || crypto.randomUUID();
  const interventionId = raw.interventionId || null;
  try {
    await saveEquipment(c, { ...parsed.data, id });
    if (interventionId) await linkEquipment(c, interventionId, id);
  } catch (err) {
    const k = known(err);
    if (k) return { errors: { _form: k } };
    throw err;
  }
  revalidatePath("/parc");
  revalidatePath(`/parc/${id}`);
  revalidatePath(`/clients/${parsed.data.clientId}`);
  if (interventionId) {
    revalidatePath(`/interventions/${interventionId}`);
    return { ok: true, id };
  }
  redirect(`/parc/${id}`);
}

export async function setEquipmentStatusAction(form: FormData) {
  const c = await ctx();
  const id = String(form.get("id"));
  await setEquipmentStatus(c, id, form.get("status") === "hors_service" ? "hors_service" : "en_service");
  revalidatePath(`/parc/${id}`);
  revalidatePath("/parc");
}

export async function renewQrAction(form: FormData) {
  const c = await ctx();
  const id = String(form.get("id"));
  await renewQrToken(c, id);
  revalidatePath(`/parc/${id}`);
}

/** Recherche de client (formulaires du parc et des interventions). */
export async function searchClientsAction(q: string) {
  const c = await ctx();
  const rows = await listClients(c, { q: q.slice(0, 80), limit: 12 });
  return rows.map((r) => ({ id: r.id, name: r.displayName, city: r.city }));
}

export async function clientSitesAction(clientId: string) {
  const c = await ctx();
  try {
    const { sites } = await getClient(c, clientId);
    return sites.map((s) => ({ id: s.id, label: s.label, city: s.city }));
  } catch (err) {
    if (err instanceof NotFoundError) return [];
    throw err;
  }
}
