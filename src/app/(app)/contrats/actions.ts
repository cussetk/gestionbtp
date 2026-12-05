"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { contractInput, fieldErrors } from "@/lib/validation";
import { NotFoundError } from "@/server/clients";
import { isContractError, prepareContractInvoice, saveContract, terminateContract } from "@/server/contracts";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string; errors?: Record<string, string> };

async function ctx() {
  return toCtx(await requireActiveSession());
}

function known(err: unknown): { ok: false; error: string } | null {
  if (isContractError(err) || err instanceof NotFoundError || err instanceof ForbiddenError) return { ok: false, error: err.message };
  return null;
}

export async function saveContractAction(input: Record<string, unknown>): Promise<Result<{ id: string }>> {
  const c = await ctx();
  const parsed = contractInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Vérifiez le formulaire", errors: fieldErrors(parsed.error) };
  const id = parsed.data.id ?? crypto.randomUUID();
  try {
    await saveContract(c, { ...parsed.data, id });
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
  revalidatePath("/contrats");
  revalidatePath(`/contrats/${id}`);
  revalidatePath(`/clients/${parsed.data.clientId}`);
  return { ok: true, id };
}

export async function terminateContractAction(form: FormData) {
  const c = await ctx();
  const id = String(form.get("id"));
  await terminateContract(c, id);
  revalidatePath("/contrats");
  revalidatePath(`/contrats/${id}`);
}

export async function prepareContractInvoiceAction(form: FormData) {
  const c = await ctx();
  const id = String(form.get("id"));
  const { documentId } = await prepareContractInvoice(c, id);
  revalidatePath("/contrats");
  revalidatePath(`/contrats/${id}`);
  redirect(`/documents/${documentId}`);
}
