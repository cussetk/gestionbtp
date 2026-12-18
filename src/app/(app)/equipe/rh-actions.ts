"use server";

import { revalidatePath } from "next/cache";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { complianceDocInput, employeeProfileInput, fieldErrors, formToObject, leaveInput, memberRateInput } from "@/lib/validation";
import {
  addMemberRate,
  cancelLeave,
  createLeave,
  decideLeave,
  deleteDoc,
  deleteMemberRate,
  HrError,
  saveDoc,
  saveEmployeeProfile,
  setDocNotApplicable,
  type DocOwner,
} from "@/server/hr";
import { NotFoundError } from "@/server/clients";

export type FormState = { errors?: Record<string, string>; values?: Record<string, string>; saved?: boolean; at?: number; message?: string };

function known(err: unknown): string | null {
  if (err instanceof HrError || err instanceof NotFoundError || err instanceof ForbiddenError) return err.message;
  return null;
}

function revalidateOwner(owner: DocOwner) {
  revalidatePath("/documents");
  revalidatePath("/tableau-de-bord");
  revalidatePath("/mon-espace");
  if (owner.scope === "membre") {
    revalidatePath(`/equipe/${owner.userId}`);
    revalidatePath("/equipe");
  }
  if (owner.scope === "materiel") {
    revalidatePath(`/materiel/${owner.assetId}`);
    revalidatePath("/materiel");
  }
}

function ownerOf(values: Record<string, string>): DocOwner {
  if (values.scope === "membre") return { scope: "membre", userId: values.userId };
  if (values.scope === "materiel") return { scope: "materiel", assetId: values.assetId };
  return { scope: "entreprise" };
}

// ─── Pièces suivies ───────────────────────────────────────────────────────

export async function docAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = toCtx(await requireActiveSession());
  const values = formToObject(form);
  const parsed = complianceDocInput.safeParse(values);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values, at: Date.now() };
  const f = form.get("file");
  const file = f instanceof File && f.size > 0 ? { name: f.name, mime: f.type, data: Buffer.from(await f.arrayBuffer()) } : null;
  try {
    await saveDoc(ctx, parsed.data, file);
  } catch (err) {
    const msg = known(err);
    if (msg) return { errors: { [err instanceof HrError && err.field ? err.field : "_form"]: msg }, values, at: Date.now() };
    throw err;
  }
  revalidateOwner(ownerOf(values));
  return { saved: true, at: Date.now() };
}

export async function docNotApplicableAction(form: FormData) {
  const ctx = toCtx(await requireActiveSession());
  const values = formToObject(form);
  const owner = ownerOf(values);
  await setDocNotApplicable(ctx, owner, values.type, values.value === "true");
  revalidateOwner(owner);
}

export async function docDeleteAction(form: FormData) {
  const ctx = toCtx(await requireActiveSession());
  const owner = await deleteDoc(ctx, String(form.get("id") ?? ""));
  revalidateOwner(owner);
}

// ─── Fiche salarié et coût horaire ────────────────────────────────────────

export async function employeeProfileAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = toCtx(await requireActiveSession());
  const values = formToObject(form);
  const parsed = employeeProfileInput.safeParse(values);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values, at: Date.now() };
  try {
    await saveEmployeeProfile(ctx, values.userId, parsed.data);
  } catch (err) {
    const msg = known(err);
    if (msg) return { errors: { _form: msg }, values, at: Date.now() };
    throw err;
  }
  revalidatePath(`/equipe/${values.userId}`);
  revalidatePath("/equipe");
  return { saved: true, at: Date.now() };
}

export async function memberRateAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = toCtx(await requireActiveSession());
  const values = formToObject(form);
  const parsed = memberRateInput.safeParse(values);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values, at: Date.now() };
  try {
    await addMemberRate(ctx, values.userId, parsed.data);
  } catch (err) {
    const msg = known(err);
    if (msg) return { errors: { _form: msg }, values, at: Date.now() };
    throw err;
  }
  revalidatePath(`/equipe/${values.userId}`);
  revalidatePath("/chantiers");
  return { saved: true, at: Date.now() };
}

export async function memberRateDeleteAction(form: FormData) {
  const ctx = toCtx(await requireActiveSession());
  const { userId } = await deleteMemberRate(ctx, String(form.get("id") ?? ""));
  revalidatePath(`/equipe/${userId}`);
}

// ─── Congés ───────────────────────────────────────────────────────────────

export async function leaveAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = toCtx(await requireActiveSession());
  const values = formToObject(form);
  const parsed = leaveInput.safeParse(values);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values, at: Date.now() };
  let status: string;
  try {
    status = (await createLeave(ctx, parsed.data)).status;
  } catch (err) {
    const msg = known(err);
    if (msg) return { errors: { [err instanceof HrError && err.field ? err.field : "_form"]: msg }, values, at: Date.now() };
    throw err;
  }
  revalidatePath("/mon-espace");
  revalidatePath("/equipe");
  if (parsed.data.userId) revalidatePath(`/equipe/${parsed.data.userId}`);
  revalidatePath("/planning");
  revalidatePath("/tableau-de-bord");
  return { saved: true, at: Date.now(), message: status === "acceptee" ? "Absence enregistrée." : "Demande envoyée : le bureau la validera." };
}

export async function leaveDecisionAction(form: FormData) {
  const ctx = toCtx(await requireActiveSession());
  const { userId } = await decideLeave(ctx, String(form.get("id") ?? ""), form.get("accept") === "true", String(form.get("note") ?? ""));
  revalidatePath(`/equipe/${userId}`);
  revalidatePath("/equipe");
  revalidatePath("/planning");
  revalidatePath("/tableau-de-bord");
  revalidatePath("/mon-espace");
}

export async function leaveCancelAction(form: FormData) {
  const ctx = toCtx(await requireActiveSession());
  const { userId } = await cancelLeave(ctx, String(form.get("id") ?? ""));
  revalidatePath(`/equipe/${userId}`);
  revalidatePath("/mon-espace");
  revalidatePath("/planning");
}
