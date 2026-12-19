"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireAdmin } from "@/lib/session";
import type { AdminCap } from "@/lib/admin-roles";
import { adminNoteInput, adminPlanInput, adminStatusInput, adminTrialInput, demoResetInput, demoSpaceInput, fieldErrors, formToObject } from "@/lib/validation";
import { addAdminNote, adminResetLink, setOrganizationPlan, setOrganizationStatus, setTrialEnd } from "@/server/admin";
import { requestOrigin } from "@/lib/origin";
import { NotFoundError } from "@/server/clients";
import { createDemoSpace, resetDemoSpace } from "@/server/demo";
import { AuthError } from "@/server/auth";
import { runOnboardingMails } from "@/server/onboarding";

export type AdminFormState = { errors?: Record<string, string>; ok?: string; status?: "en_attente" | "active" | "suspendue" };

async function adminCtx(cap: AdminCap) {
  const s = await requireAdmin(cap);
  return { userId: s.userId, isPlatformAdmin: s.isPlatformAdmin };
}

export async function setStatusAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const ctx = await adminCtx("entreprises.decider");
  const parsed = adminStatusInput.safeParse(formToObject(form));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  if (parsed.data.status === "suspendue" && !parsed.data.reason) {
    return { errors: { reason: "Indiquez le motif : il sera affiché au client." } };
  }
  await setOrganizationStatus(ctx, parsed.data.orgId, parsed.data.status, parsed.data.reason);
  if (parsed.data.status === "active") {
    // E-mail de bienvenue de l'essai tout de suite, sans attendre l'envoi quotidien.
    const origin = await requestOrigin();
    const orgId = parsed.data.orgId;
    after(() => runOnboardingMails({ appUrl: origin, orgId }).catch((e) => console.error("[accompagnement] bienvenue", e)));
  }
  revalidatePath("/admin", "layout");
  revalidatePath(`/admin/${parsed.data.orgId}`);
  const labels = { active: "Espace validé", suspendue: "Espace suspendu", en_attente: "Espace remis en attente" };
  return { ok: labels[parsed.data.status], status: parsed.data.status };
}

export async function setPlanAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const ctx = await adminCtx("entreprises.decider");
  const parsed = adminPlanInput.safeParse(formToObject(form));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  await setOrganizationPlan(ctx, parsed.data.orgId, parsed.data.plan);
  revalidatePath(`/admin/${parsed.data.orgId}`);
  return { ok: "Formule mise à jour" };
}

export async function setTrialEndAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const ctx = await adminCtx("entreprises.decider");
  const parsed = adminTrialInput.safeParse(formToObject(form));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  try {
    await setTrialEnd(ctx, parsed.data.orgId, parsed.data.endsOn);
  } catch (e) {
    if (e instanceof NotFoundError) return { errors: { endsOn: e.message } };
    throw e;
  }
  revalidatePath(`/admin/${parsed.data.orgId}`);
  return { ok: "Fin d'essai enregistrée" };
}

export async function addNoteAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const ctx = await adminCtx("support");
  const parsed = adminNoteInput.safeParse(formToObject(form));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  await addAdminNote(ctx, parsed.data.orgId, parsed.data.note);
  revalidatePath(`/admin/${parsed.data.orgId}`);
  return { ok: "Note ajoutée" };
}

export type DemoFormState = { errors?: Record<string, string>; ok?: string; at?: number; values?: { fullName?: string; email?: string } };

export async function createDemoAction(_prev: DemoFormState, form: FormData): Promise<DemoFormState> {
  const ctx = await adminCtx("demo");
  const raw = formToObject(form);
  const values = { fullName: String(raw.fullName ?? ""), email: String(raw.email ?? "") };
  const parsed = demoSpaceInput.safeParse(raw);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };
  try {
    await createDemoSpace(ctx, parsed.data);
  } catch (err) {
    if (err instanceof AuthError) return { errors: { [err.field ?? "_form"]: err.message }, values };
    throw err;
  }
  revalidatePath("/admin", "layout");
  revalidatePath("/admin/demo");
  return { ok: "Espace de démo créé et rempli.", at: Date.now() };
}

export async function resetDemoAction(_prev: DemoFormState, form: FormData): Promise<DemoFormState> {
  const ctx = await adminCtx("demo");
  const parsed = demoResetInput.safeParse(formToObject(form));
  if (!parsed.success) return { errors: { _form: "Espace introuvable" } };
  await resetDemoSpace(ctx, parsed.data.orgId);
  revalidatePath("/admin", "layout");
  revalidatePath("/admin/demo");
  return { ok: "Données remises à zéro : un jeu neuf, daté d'aujourd'hui.", at: Date.now() };
}

export type AdminResetState = { url?: string; name?: string; phone?: string | null; error?: string; at?: number };

export async function adminResetLinkAction(_prev: AdminResetState, form: FormData): Promise<AdminResetState> {
  const ctx = await adminCtx("support");
  try {
    const r = await adminResetLink(ctx, String(form.get("orgId") ?? ""), String(form.get("userId") ?? ""));
    revalidatePath(`/admin/${form.get("orgId")}`);
    return { url: `${await requestOrigin()}/reinitialiser/${r.token}`, name: r.fullName, phone: r.phone, at: Date.now() };
  } catch (err) {
    if (err instanceof NotFoundError) return { error: err.message };
    throw err;
  }
}
