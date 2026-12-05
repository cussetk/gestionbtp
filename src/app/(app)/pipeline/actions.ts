"use server";

import { revalidatePath } from "next/cache";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { fieldErrors, followUpInput, formToObject } from "@/lib/validation";
import { NotFoundError } from "@/server/clients";
import { updateFollowUp } from "@/server/pipeline";

export type FollowUpState = { errors?: Record<string, string>; ok?: string; at?: number };

export async function updateFollowUpAction(_prev: FollowUpState, form: FormData): Promise<FollowUpState> {
  const c = toCtx(await requireActiveSession());
  const parsed = followUpInput.safeParse(formToObject(form));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  try {
    await updateFollowUp(c, parsed.data);
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof ForbiddenError) return { errors: { _form: err.message } };
    throw err;
  }
  revalidatePath("/pipeline");
  revalidatePath(`/documents/${parsed.data.id}`);
  return { ok: "Suivi enregistré", at: Date.now() };
}
