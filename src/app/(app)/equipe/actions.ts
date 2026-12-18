"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission, toCtx } from "@/lib/session";
import { ForbiddenError } from "@/lib/permissions";
import { employeeCreateInput, fieldErrors, formList, formToObject, invitationInput, memberUpdateInput, subcontractorInput } from "@/lib/validation";
import {
  createInvitation,
  createSubcontractor,
  memberResetLink,
  revokeInvitation,
  setMemberActive,
  setMemberAccess,
  createEmployee,
  TeamError,
  updateMember,
  updateSubcontractor,
} from "@/server/team";
import { requestOrigin } from "@/lib/origin";
import { NotFoundError } from "@/server/clients";

export type InviteState = {
  errors?: Record<string, string>;
  values?: Record<string, string>;
  permissions?: string[];
  link?: string;
  invitee?: { fullName: string; email: string };
};

async function origin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function inviteAction(_prev: InviteState, form: FormData): Promise<InviteState> {
  const ctx = toCtx(await requirePermission("equipe.gerer"));
  const values = formToObject(form);
  const permissions = formList(form, "permissions");
  const parsed = invitationInput.safeParse({ ...values, permissions });
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values, permissions };
  try {
    const { token } = await createInvitation(ctx, parsed.data);
    revalidatePath("/equipe");
    return {
      link: `${await origin()}/invitation/${token}`,
      invitee: { fullName: parsed.data.fullName, email: parsed.data.email },
    };
  } catch (err) {
    if (err instanceof TeamError) return { errors: { [err.field ?? "_form"]: err.message }, values, permissions };
    if (err instanceof ForbiddenError) return { errors: { _form: err.message }, values, permissions };
    throw err;
  }
}

export type MemberState = { errors?: Record<string, string>; saved?: boolean };

export async function updateMemberAction(_prev: MemberState, form: FormData): Promise<MemberState> {
  const ctx = toCtx(await requirePermission("equipe.gerer"));
  const parsed = memberUpdateInput.safeParse({ ...formToObject(form), permissions: formList(form, "permissions") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  try {
    await updateMember(ctx, parsed.data);
  } catch (err) {
    if (err instanceof TeamError || err instanceof NotFoundError || err instanceof ForbiddenError) {
      return { errors: { _form: err.message } };
    }
    throw err;
  }
  revalidatePath("/equipe");
  revalidatePath(`/equipe/${parsed.data.userId}`);
  return { saved: true };
}

export async function setMemberActiveAction(form: FormData) {
  const ctx = toCtx(await requirePermission("equipe.gerer"));
  const userId = String(form.get("userId"));
  await setMemberActive(ctx, userId, form.get("active") === "true");
  revalidatePath("/equipe");
  redirect(`/equipe/${userId}`);
}

export async function revokeInvitationAction(form: FormData) {
  const ctx = toCtx(await requirePermission("equipe.gerer"));
  await revokeInvitation(ctx, String(form.get("id")));
  revalidatePath("/equipe");
  redirect("/equipe");
}

export type ResetLinkState = { url?: string; name?: string; phone?: string | null; error?: string; at?: number };

/** Lien de réinitialisation du mot de passe d'un membre (pas d'e-mail : on le transmet soi-même). */
export async function memberResetLinkAction(_prev: ResetLinkState, form: FormData): Promise<ResetLinkState> {
  const c = toCtx(await requirePermission("equipe.gerer"));
  try {
    const r = await memberResetLink(c, String(form.get("userId") ?? ""));
    return { url: `${await requestOrigin()}/reinitialiser/${r.token}`, name: r.fullName, phone: r.phone, at: Date.now() };
  } catch (err) {
    if (err instanceof TeamError || err instanceof NotFoundError || err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

// ─── Sous-traitants ───────────────────────────────────────────────────────

export type SubcontractorState = {
  errors?: Record<string, string>;
  values?: Record<string, string>;
  permissions?: string[];
  saved?: boolean;
  /** Lien pour choisir son mot de passe (accès au logiciel). */
  link?: string;
  name?: string;
  email?: string | null;
  userId?: string;
  at?: number;
};

export async function subcontractorAction(_prev: SubcontractorState, form: FormData): Promise<SubcontractorState> {
  const ctx = toCtx(await requirePermission("equipe.gerer"));
  const values = formToObject(form);
  const permissions = formList(form, "permissions");
  const userId = values.userId || null;
  const parsed = subcontractorInput.safeParse({ ...values, permissions, access: userId ? "" : values.access });
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values, permissions };
  try {
    if (userId) {
      await updateSubcontractor(ctx, userId, parsed.data);
      revalidatePath(`/equipe/${userId}`);
      revalidatePath("/equipe");
      return { saved: true, at: Date.now() };
    }
    const r = await createSubcontractor(ctx, parsed.data);
    revalidatePath("/equipe");
    revalidatePath("/planning");
    if (!r.token) redirect(`/equipe/${r.userId}?onglet=documents`);
    return { link: `${await requestOrigin()}/reinitialiser/${r.token}`, name: parsed.data.companyName, email: parsed.data.email, userId: r.userId, at: Date.now() };
  } catch (err) {
    if (err instanceof TeamError) return { errors: { [err.field ?? "_form"]: err.message }, values, permissions };
    if (err instanceof NotFoundError || err instanceof ForbiddenError) return { errors: { _form: err.message }, values, permissions };
    throw err;
  }
}

export type AccessState = { error?: string; link?: string; at?: number };

/** Donner (avec lien de mot de passe) ou retirer l'accès au logiciel à un membre. */
export async function memberAccessAction(_prev: AccessState, form: FormData): Promise<AccessState> {
  const ctx = toCtx(await requirePermission("equipe.gerer"));
  const userId = String(form.get("userId") ?? "");
  const access = form.get("access") === "true";
  try {
    const r = await setMemberAccess(ctx, userId, access, String(form.get("email") ?? "") || null);
    revalidatePath(`/equipe/${userId}`);
    revalidatePath("/equipe");
    return { link: r.token ? `${await requestOrigin()}/reinitialiser/${r.token}` : undefined, at: Date.now() };
  } catch (err) {
    if (err instanceof TeamError || err instanceof NotFoundError || err instanceof ForbiddenError) return { error: err.message, at: Date.now() };
    throw err;
  }
}

// ─── Salariés ajoutés par le bureau ───────────────────────────────────────

export async function employeeAction(_prev: SubcontractorState, form: FormData): Promise<SubcontractorState> {
  const ctx = toCtx(await requirePermission("equipe.gerer"));
  const values = formToObject(form);
  const permissions = formList(form, "permissions");
  const parsed = employeeCreateInput.safeParse({ ...values, permissions });
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values, permissions };
  let r: { userId: string; token: string | null };
  try {
    r = await createEmployee(ctx, parsed.data);
  } catch (err) {
    if (err instanceof TeamError) return { errors: { [err.field ?? "_form"]: err.message }, values, permissions };
    if (err instanceof NotFoundError || err instanceof ForbiddenError) return { errors: { _form: err.message }, values, permissions };
    throw err;
  }
  revalidatePath("/equipe");
  revalidatePath("/planning");
  if (!r.token) redirect(`/equipe/${r.userId}?onglet=fiche`);
  return { link: `${await requestOrigin()}/reinitialiser/${r.token}`, name: parsed.data.fullName, email: parsed.data.email, userId: r.userId, at: Date.now() };
}
