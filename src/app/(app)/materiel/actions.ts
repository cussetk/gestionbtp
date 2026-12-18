"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { assetInput, bookingInput, fieldErrors, formToObject } from "@/lib/validation";
import { AssetError, BookingConflictError, deleteAsset, deleteBooking, returnBooking, saveAsset, saveBooking } from "@/server/assets";
import { NotFoundError } from "@/server/clients";

export type AssetFormState = { errors?: Record<string, string>; values?: Record<string, string>; saved?: boolean; at?: number };
export type BookingState = AssetFormState & { conflict?: { message: string; nextFree: string; canExtend: boolean } };

function known(err: unknown): string | null {
  if (err instanceof AssetError || err instanceof NotFoundError || err instanceof ForbiddenError) return err.message;
  return null;
}

function refresh(assetId?: string) {
  revalidatePath("/materiel");
  if (assetId) revalidatePath(`/materiel/${assetId}`);
  revalidatePath("/planning");
  revalidatePath("/tableau-de-bord");
}

export async function assetAction(_prev: AssetFormState, form: FormData): Promise<AssetFormState> {
  const ctx = toCtx(await requireActiveSession());
  const values = formToObject(form);
  const parsed = assetInput.safeParse(values);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values, at: Date.now() };
  let id: string;
  try {
    id = (await saveAsset(ctx, parsed.data)).id;
  } catch (err) {
    const msg = known(err);
    if (msg) return { errors: { _form: msg }, values, at: Date.now() };
    throw err;
  }
  refresh(id);
  if (values.mode === "create") redirect(`/materiel/${id}`);
  return { saved: true, at: Date.now() };
}

export async function assetDeleteAction(_prev: AssetFormState, form: FormData): Promise<AssetFormState> {
  const ctx = toCtx(await requireActiveSession());
  try {
    await deleteAsset(ctx, String(form.get("id") ?? ""));
  } catch (err) {
    const msg = known(err);
    if (msg) return { errors: { _form: msg }, at: Date.now() };
    throw err;
  }
  refresh();
  redirect("/materiel");
}

export async function bookingAction(_prev: BookingState, form: FormData): Promise<BookingState> {
  const ctx = toCtx(await requireActiveSession());
  const values = formToObject(form);
  const parsed = bookingInput.safeParse(values);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values, at: Date.now() };
  try {
    await saveBooking(ctx, parsed.data);
  } catch (err) {
    if (err instanceof BookingConflictError) return { conflict: { message: err.message, nextFree: err.nextFree, canExtend: err.canExtend }, values, at: Date.now() };
    const msg = known(err);
    if (msg) return { errors: { _form: msg }, values, at: Date.now() };
    throw err;
  }
  refresh(parsed.data.assetId);
  if (parsed.data.documentId) revalidatePath(`/chantiers/${parsed.data.documentId}`);
  return { saved: true, at: Date.now() };
}

export async function bookingReturnAction(form: FormData) {
  const ctx = toCtx(await requireActiveSession());
  const { assetId } = await returnBooking(ctx, String(form.get("id") ?? ""), String(form.get("on") ?? ""));
  refresh(assetId);
}

export async function bookingDeleteAction(form: FormData) {
  const ctx = toCtx(await requireActiveSession());
  const { assetId } = await deleteBooking(ctx, String(form.get("id") ?? ""));
  refresh(assetId);
}
