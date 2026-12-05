"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { fieldErrors, fluidRecordInput, interventionInput, interventionReportInput } from "@/lib/validation";
import { NotFoundError } from "@/server/clients";
import { equipmentOptions } from "@/server/equipments";
import {
  addPhoto,
  cancelIntervention,
  createInterventionShareLink,
  deleteFluidRecord,
  finishIntervention,
  isInterventionError,
  linkEquipment,
  removePhoto,
  saveFluidRecord,
  saveIntervention,
  saveReport,
  signIntervention,
  startIntervention,
  unlinkEquipment,
} from "@/server/interventions";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string; errors?: Record<string, string> };

async function ctx() {
  return toCtx(await requireActiveSession());
}

function known(err: unknown): { ok: false; error: string } | null {
  if (isInterventionError(err) || err instanceof NotFoundError || err instanceof ForbiddenError) return { ok: false, error: err.message };
  return null;
}

function refresh(id: string) {
  revalidatePath(`/interventions/${id}`);
  revalidatePath("/planning");
}

async function run<T extends object>(id: string, fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const out = await fn();
    refresh(id);
    return { ok: true, ...out };
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
}

export async function saveInterventionAction(input: unknown): Promise<Result<{ id: string }>> {
  const c = await ctx();
  const parsed = interventionInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Vérifiez le formulaire", errors: fieldErrors(parsed.error) };
  return run(parsed.data.id, () => saveIntervention(c, parsed.data));
}

export async function cancelInterventionAction(form: FormData) {
  const c = await ctx();
  const id = String(form.get("id"));
  await cancelIntervention(c, id);
  refresh(id);
  redirect("/planning");
}

export async function startInterventionAction(id: string): Promise<Result> {
  const c = await ctx();
  return run(id, async () => (await startIntervention(c, id), {}));
}

export async function saveReportAction(input: unknown): Promise<Result> {
  const c = await ctx();
  const parsed = interventionReportInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Rapport invalide" };
  return run(parsed.data.id, async () => (await saveReport(c, parsed.data), {}));
}

export async function saveFluidRecordAction(input: unknown): Promise<Result> {
  const c = await ctx();
  const parsed = fluidRecordInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Fiche invalide", errors: fieldErrors(parsed.error) };
  return run(parsed.data.interventionId, async () => (await saveFluidRecord(c, parsed.data), {}));
}

export async function deleteFluidRecordAction(interventionId: string, equipmentId: string): Promise<Result> {
  const c = await ctx();
  return run(interventionId, async () => (await deleteFluidRecord(c, interventionId, equipmentId), {}));
}

export async function linkEquipmentAction(interventionId: string, equipmentId: string): Promise<Result> {
  const c = await ctx();
  return run(interventionId, async () => (await linkEquipment(c, interventionId, equipmentId), {}));
}

export async function unlinkEquipmentAction(interventionId: string, equipmentId: string): Promise<Result> {
  const c = await ctx();
  return run(interventionId, async () => (await unlinkEquipment(c, interventionId, equipmentId), {}));
}

/** Photo déjà réduite (JPEG) envoyée en base64 ; l'id évite un doublon si l'envoi est rejoué. */
export async function addPhotoAction(input: { id: string; interventionId: string; data: string; caption: string | null }): Promise<Result> {
  const c = await ctx();
  if (!/^[0-9a-f-]{36}$/i.test(input.id) || !/^[0-9a-f-]{36}$/i.test(input.interventionId)) return { ok: false, error: "Identifiant invalide" };
  const b64 = input.data.replace(/^data:image\/jpeg;base64,/, "");
  return run(input.interventionId, async () => (await addPhoto(c, { id: input.id, interventionId: input.interventionId, data: Buffer.from(b64, "base64"), caption: input.caption?.slice(0, 200) || null }), {}));
}

export async function removePhotoAction(interventionId: string, photoId: string): Promise<Result> {
  const c = await ctx();
  return run(interventionId, async () => (await removePhoto(c, interventionId, photoId), {}));
}

export async function signInterventionAction(input: { id: string; signerName: string | null; image: string | null; clientAbsent: boolean }): Promise<Result> {
  const c = await ctx();
  const image = input.image ? Buffer.from(input.image.replace(/^data:image\/png;base64,/, ""), "base64") : null;
  return run(input.id, async () => (await signIntervention(c, input.id, { signerName: input.signerName?.slice(0, 120) ?? null, image, clientAbsent: input.clientAbsent }), {}));
}

export async function finishInterventionAction(id: string): Promise<Result<{ number: string }>> {
  const c = await ctx();
  const res = await run(id, () => finishIntervention(c, id));
  if (res.ok) {
    revalidatePath("/parc");
    revalidatePath("/fluides");
  }
  return res;
}

export async function interventionShareLinkAction(id: string): Promise<Result<{ url: string }>> {
  const c = await ctx();
  try {
    const token = await createInterventionShareLink(c, id);
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
    return { ok: true, url: `${proto}://${host}/i/${token}` };
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
}

export async function equipmentOptionsAction(clientId: string) {
  const c = await ctx();
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return [];
  return equipmentOptions(c, clientId);
}
