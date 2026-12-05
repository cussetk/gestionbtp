"use server";

import { revalidatePath } from "next/cache";
import { requireActiveSession, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { requestOrigin } from "@/lib/origin";
import { fieldErrors, opportunitySettingsInput } from "@/lib/validation";
import { OPPORTUNITY_KINDS, type OpportunityKind } from "@/lib/opportunities";
import { NotFoundError } from "@/server/clients";
import { DocumentError } from "@/server/documents";
import { isOpportunityError, prepareMessage, recordAction, updateOpportunitySettings } from "@/server/opportunities";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function ctx() {
  return toCtx(await requireActiveSession());
}

const isKind = (k: string): k is OpportunityKind => OPPORTUNITY_KINDS.some((x) => x.key === k);
const UUID = /^[0-9a-f-]{36}$/i;

function known(err: unknown): { ok: false; error: string } | null {
  if (isOpportunityError(err) || err instanceof NotFoundError || err instanceof ForbiddenError) return { ok: false, error: err.message };
  if (err instanceof DocumentError) return { ok: false, error: err.message };
  return null;
}

/** Devis / facture : crée le lien de consultation et renvoie le message complet. */
export async function prepareMessageAction(kind: string, refId: string): Promise<Result<{ message: string }>> {
  const c = await ctx();
  if (!isKind(kind) || !UUID.test(refId)) return { ok: false, error: "Opportunité invalide" };
  try {
    const { message } = await prepareMessage(c, kind, refId);
    return { ok: true, message: message.replace("__ORIGIN__", await requestOrigin()) };
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
}

export async function recordActionAction(input: { kind: string; refId: string; action: string; channel: string | null }): Promise<Result> {
  const c = await ctx();
  if (!isKind(input.kind) || !UUID.test(input.refId) || !["envoye", "plus_tard", "ignore"].includes(input.action)) return { ok: false, error: "Action invalide" };
  try {
    await recordAction(c, { kind: input.kind, refId: input.refId, action: input.action as "envoye" | "plus_tard" | "ignore", channel: input.channel === "whatsapp" || input.channel === "email" ? input.channel : null });
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
  revalidatePath("/relances");
  return { ok: true };
}

export type SettingsState = { errors?: Record<string, string>; ok?: string; at?: number };

export async function updateOpportunitySettingsAction(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const c = await ctx();
  const templates = Object.fromEntries(OPPORTUNITY_KINDS.map((k) => [k.key, String(form.get(`template:${k.key}`) ?? "")]));
  const parsed = opportunitySettingsInput.safeParse({
    maintenanceReminderMonths: form.get("maintenanceReminderMonths"),
    quoteFollowUpDays: form.get("quoteFollowUpDays"),
    unpaidReminderDays: form.get("unpaidReminderDays"),
    templates,
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  try {
    await updateOpportunitySettings(c, parsed.data);
  } catch (err) {
    const k = known(err);
    if (k) return { errors: { _form: k.error } };
    throw err;
  }
  revalidatePath("/relances");
  return { ok: "Réglages des relances enregistrés", at: Date.now() };
}
