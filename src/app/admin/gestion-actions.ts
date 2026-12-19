"use server";

/**
 * Actions de l'espace gestionnaire : double authentification, gestionnaires, abonnements
 * manuels, prospection.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin, requirePlatformAdmin } from "@/lib/session";
import { ADMIN_ROLES, type AdminCap, type AdminRole } from "@/lib/admin-roles";
import {
  AdminSecurityError,
  addAdmin,
  beginTwoFactor,
  confirmTwoFactor,
  regenerateRecoveryCodes,
  removeAdmin,
  resetTwoFactor,
  setAdminRole,
  setTwoFactorRequired,
  twoFactorRequired,
  verifyAdminSession,
} from "@/server/admin-security";
import { BillingError, recordManualPayment, setManualSubscription, stopManualSubscription } from "@/server/billing";
import {
  ProspectError,
  deleteProspect,
  importProspects,
  linkProspectOrg,
  logProspectActivity,
  moveProspect,
  saveProspect,
  saveTemplate,
  setProspectionGoal,
  snoozeProspect,
  type ProspectInput,
} from "@/server/prospects";
import { PROSPECT_STAGES, parseProspectCsv, type ProspectStage } from "@/lib/prospects";
import { addDays, localDate } from "@/lib/dates";
import { fieldErrors, formToObject } from "@/lib/validation";

export type ActState = { ok?: string; error?: string; errors?: Record<string, string>; codes?: string[]; at?: number };

const TZ = "America/Guadeloupe";

async function admin(cap?: AdminCap) {
  const s = await requireAdmin(cap);
  return { userId: s.userId, role: s.admin.role, tokenHash: s.admin.tokenHash };
}

/** Erreurs métier affichées telles quelles ; le reste remonte. */
function known(e: unknown): ActState {
  if (e instanceof AdminSecurityError || e instanceof BillingError) return { error: e.message, at: Date.now() };
  if (e instanceof ProspectError) return e.field ? { errors: { [e.field]: e.message }, at: Date.now() } : { error: e.message, at: Date.now() };
  throw e;
}

// ─── Double authentification ──────────────────────────────────────────────

export async function verifyTwoFactorAction(_p: ActState, form: FormData): Promise<ActState> {
  const s = await requirePlatformAdmin();
  if (!s.admin) redirect("/acces-refuse");
  const code = String(form.get("code") ?? "").replace(/\s/g, "");
  if (!code) return { errors: { code: "Saisissez le code." } };
  try {
    await verifyAdminSession({ userId: s.userId, tokenHash: s.admin.tokenHash }, code);
  } catch (e) {
    return known(e);
  }
  revalidatePath("/admin", "layout");
  redirect(String(form.get("next") ?? "") === "/admin/securite" ? "/admin/securite" : "/admin");
}

/** Prépare un nouveau secret : la page affiche ensuite le QR code. */
export async function startTwoFactorAction(): Promise<void> {
  const s = await requirePlatformAdmin();
  if (!s.admin || s.admin.twoFactor) redirect("/admin/securite");
  await beginTwoFactor(s.userId);
  // Tant que la 2FA exigée n'est pas active, la page de vérification guide l'activation.
  redirect((await twoFactorRequired()) ? "/admin/verification" : "/admin/securite");
}

export async function confirmTwoFactorAction(_p: ActState, form: FormData): Promise<ActState> {
  const s = await requirePlatformAdmin();
  if (!s.admin) redirect("/acces-refuse");
  const code = String(form.get("code") ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) return { errors: { code: "Le code fait 6 chiffres." } };
  try {
    // Pas de revalidation ici : la page garderait l'état « active » et les codes s'effaceraient
    // avant d'avoir été notés. Le lien « J'ai mis mes codes de côté » recharge la suite.
    const codes = await confirmTwoFactor({ userId: s.userId, role: s.admin.role, tokenHash: s.admin.tokenHash }, code);
    return { ok: "Double authentification activée.", codes };
  } catch (e) {
    return known(e);
  }
}

export async function regenerateCodesAction(): Promise<ActState> {
  const a = await admin();
  const codes = await regenerateRecoveryCodes(a);
  return { ok: "Nouveaux codes de secours : les anciens ne fonctionnent plus.", codes };
}

export async function disableOwnTwoFactorAction(_p: ActState, form: FormData): Promise<ActState> {
  const a = await admin();
  try {
    await resetTwoFactor(a, a.userId, String(form.get("code") ?? "").replace(/\s/g, ""));
  } catch (e) {
    return known(e);
  }
  revalidatePath("/admin", "layout");
  return { ok: "Double authentification désactivée." };
}

export async function requireTwoFactorAction(_p: ActState, form: FormData): Promise<ActState> {
  const a = await admin("gestionnaires");
  const on = form.get("required") === "1";
  try {
    await setTwoFactorRequired(a, on);
  } catch (e) {
    return known(e);
  }
  revalidatePath("/admin/securite");
  return { ok: on ? "La double authentification est maintenant exigée de tous les gestionnaires." : "La double authentification n'est plus exigée." };
}

// ─── Gestionnaires ────────────────────────────────────────────────────────

const roleSchema = z.enum(Object.keys(ADMIN_ROLES) as [AdminRole, ...AdminRole[]], { message: "Choisissez un rôle." });

export async function addAdminAction(_p: ActState, form: FormData): Promise<ActState> {
  const a = await admin("gestionnaires");
  const parsed = z.object({ email: z.string().trim().email("E-mail invalide."), role: roleSchema }).safeParse(formToObject(form));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  try {
    await addAdmin(a, parsed.data.email, parsed.data.role);
  } catch (e) {
    return known(e);
  }
  revalidatePath("/admin/gestionnaires");
  return { ok: "Gestionnaire ajouté. À sa prochaine visite de l'espace gestionnaire, il pourra activer sa double authentification.", at: Date.now() };
}

export async function setAdminRoleAction(_p: ActState, form: FormData): Promise<ActState> {
  const a = await admin("gestionnaires");
  const role = roleSchema.safeParse(form.get("role"));
  if (!role.success) return { error: "Rôle inconnu." };
  try {
    await setAdminRole(a, String(form.get("userId")), role.data);
  } catch (e) {
    return known(e);
  }
  revalidatePath("/admin/gestionnaires");
  return { ok: "Rôle modifié.", at: Date.now() };
}

export async function removeAdminAction(_p: ActState, form: FormData): Promise<ActState> {
  const a = await admin("gestionnaires");
  try {
    await removeAdmin(a, String(form.get("userId")));
  } catch (e) {
    revalidatePath("/admin/gestionnaires");
    return known(e);
  }
  revalidatePath("/admin/gestionnaires");
  return { ok: "Accès retiré.", at: Date.now() };
}

export async function resetAdminTwoFactorAction(_p: ActState, form: FormData): Promise<ActState> {
  const a = await admin("gestionnaires");
  try {
    await resetTwoFactor(a, String(form.get("userId")));
  } catch (e) {
    return known(e);
  }
  revalidatePath("/admin/gestionnaires");
  return { ok: "Double authentification réinitialisée : il devra la réactiver.", at: Date.now() };
}

// ─── Abonnements ──────────────────────────────────────────────────────────

const euroCents = (v: unknown) => {
  const s = String(v ?? "").replace(/\s/g, "").replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};

export async function manualSubscriptionAction(_p: ActState, form: FormData): Promise<ActState> {
  const a = await admin("abonnements");
  const f = formToObject(form);
  const users = Number(f.users);
  const amount = euroCents(f.amount);
  const errors: Record<string, string> = {};
  if (!Number.isInteger(users) || users < 1 || users > 200) errors.users = "Entre 1 et 200.";
  if (Number.isNaN(amount) || (amount !== null && amount <= 0)) errors.amount = "Montant invalide.";
  if (f.cycle !== "mensuel" && f.cycle !== "annuel") errors.cycle = "Choisissez la périodicité.";
  if (Object.keys(errors).length) return { errors };
  try {
    await setManualSubscription(a.userId, f.orgId, { planKey: f.planKey, cycle: f.cycle as "mensuel" | "annuel", users, amountCents: amount, note: f.note?.trim() || null });
  } catch (e) {
    return known(e);
  }
  revalidatePath(`/admin/${f.orgId}`);
  revalidatePath("/admin/abonnements");
  return { ok: "Abonnement enregistré : il compte dans le revenu mensuel.", at: Date.now() };
}

export async function stopSubscriptionAction(_p: ActState, form: FormData): Promise<ActState> {
  const a = await admin("abonnements");
  const orgId = String(form.get("orgId"));
  try {
    await stopManualSubscription(a.userId, orgId, String(form.get("reason") ?? "").trim() || null);
  } catch (e) {
    return known(e);
  }
  revalidatePath(`/admin/${orgId}`);
  return { ok: "Abonnement arrêté : l'espace repasse en essai terminé.", at: Date.now() };
}

export async function manualPaymentAction(_p: ActState, form: FormData): Promise<ActState> {
  const a = await admin("abonnements");
  const f = formToObject(form);
  const amount = euroCents(f.amount);
  if (!amount || Number.isNaN(amount) || amount <= 0) return { errors: { amount: "Indiquez le montant reçu." } };
  const on = /^\d{4}-\d{2}-\d{2}$/.test(f.on ?? "") ? f.on : localDate(TZ);
  try {
    await recordManualPayment(a.userId, f.orgId, amount, on, f.note?.trim() || null);
  } catch (e) {
    return known(e);
  }
  revalidatePath(`/admin/${f.orgId}`);
  return { ok: "Paiement enregistré.", at: Date.now() };
}

// ─── Prospection ──────────────────────────────────────────────────────────

const opt = z
  .string()
  .trim()
  .max(300)
  .transform((v) => v || null)
  .nullable()
  .optional()
  .transform((v) => v ?? null);

const prospectSchema = z.object({
  company: z.string().trim().min(1, "Indiquez le nom de l'entreprise.").max(200),
  contactName: opt,
  phone: opt,
  email: z
    .string()
    .trim()
    .max(200)
    .refine((v) => !v || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "E-mail invalide.")
    .transform((v) => v.toLowerCase() || null)
    .optional()
    .transform((v) => v ?? null),
  city: opt,
  trade: opt,
  size: opt,
  website: opt,
  siren: opt,
  source: opt,
  stage: z.enum(PROSPECT_STAGES.map((s) => s.key) as [ProspectStage, ...ProspectStage[]]).default("nouveau"),
  priority: z
    .enum(["haute", "moyenne", "basse", ""])
    .optional()
    .transform((v) => v || null),
  planKey: z
    .enum(["essentiel", "pro", "expert", ""])
    .optional()
    .transform((v) => v || null),
  usersEstimate: z
    .string()
    .optional()
    .transform((v) => (v && Number(v) > 0 ? Math.min(500, Math.round(Number(v))) : null)),
  nextAction: opt,
  nextActionOn: z
    .string()
    .optional()
    .transform((v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)),
  notes: z
    .string()
    .trim()
    .max(4000)
    .optional()
    .transform((v) => v || null),
});

export async function saveProspectAction(_p: ActState, form: FormData): Promise<ActState> {
  const a = await admin("prospection");
  const raw = formToObject(form);
  const parsed = prospectSchema.safeParse(raw);
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  if (!parsed.data.phone && !parsed.data.email) return { errors: { phone: "Indiquez au moins un téléphone ou un e-mail." } };
  let id: string;
  try {
    ({ id } = await saveProspect(a.userId, parsed.data as ProspectInput, raw.id || undefined));
  } catch (e) {
    return known(e);
  }
  revalidatePath("/admin/prospection", "layout");
  redirect(`/admin/prospection/${id}`);
}

export async function moveProspectAction(form: FormData): Promise<void> {
  const a = await admin("prospection");
  await moveProspect(a.userId, String(form.get("id")), String(form.get("stage")) as ProspectStage, String(form.get("reason") ?? "").trim() || null);
  revalidatePath("/admin/prospection", "layout");
}

export async function logActivityAction(_p: ActState, form: FormData): Promise<ActState> {
  const a = await admin("prospection");
  const f = formToObject(form);
  const text = (f.text ?? "").trim();
  if (!text && f.kind === "note") return { errors: { text: "Écrivez la note." } };
  const on = /^\d{4}-\d{2}-\d{2}$/.test(f.nextActionOn ?? "") ? f.nextActionOn : null;
  try {
    await logProspectActivity(a.userId, f.id, f.kind || "note", text, f.nextAction !== undefined || on ? { action: f.nextAction?.trim() || null, on } : undefined);
  } catch (e) {
    return known(e);
  }
  revalidatePath("/admin/prospection", "layout");
  return { ok: "Enregistré.", at: Date.now() };
}

export async function snoozeProspectAction(form: FormData): Promise<void> {
  await admin("prospection");
  const days = Math.max(1, Math.min(30, Number(form.get("days")) || 1));
  await snoozeProspect(String(form.get("id")), addDays(localDate(TZ), days));
  revalidatePath("/admin/prospection", "layout");
}

export async function deleteProspectAction(form: FormData): Promise<void> {
  await admin("prospection");
  await deleteProspect(String(form.get("id")));
  revalidatePath("/admin/prospection", "layout");
  redirect("/admin/prospection/liste");
}

export async function linkProspectOrgAction(form: FormData): Promise<void> {
  const a = await admin("prospection");
  const orgId = String(form.get("orgId") ?? "");
  await linkProspectOrg(a.userId, String(form.get("id")), orgId || null);
  revalidatePath("/admin/prospection", "layout");
}

export async function prospectionGoalAction(_p: ActState, form: FormData): Promise<ActState> {
  await admin("prospection");
  const n = Number(form.get("goal"));
  if (!Number.isFinite(n) || n < 1) return { errors: { goal: "Un nombre de clients, au moins 1." } };
  await setProspectionGoal(n);
  revalidatePath("/admin/prospection", "layout");
  return { ok: "Objectif enregistré.", at: Date.now() };
}

export async function importProspectsAction(_p: ActState, form: FormData): Promise<ActState> {
  const a = await admin("prospection");
  const file = form.get("file");
  let text = String(form.get("text") ?? "");
  if (file instanceof File && file.size > 0) {
    if (file.size > 2_000_000) return { errors: { file: "Fichier trop lourd (2 Mo au plus)." } };
    text = await file.text();
  }
  if (!text.trim()) return { errors: { file: "Choisissez un fichier CSV ou collez les lignes." } };
  const parsed = parseProspectCsv(text);
  if (!parsed.mapped.company) return { error: "Colonne « Entreprise » introuvable : la première ligne doit contenir les noms de colonnes (Entreprise, Téléphone, Commune…)." };
  const r = await importProspects(a.userId, parsed.rows, String(form.get("source") ?? "").trim() || "Import", localDate(TZ));
  revalidatePath("/admin/prospection", "layout");
  return {
    ok: `${r.created} prospect${r.created > 1 ? "s" : ""} ajouté${r.created > 1 ? "s" : ""}${r.skipped ? `, ${r.skipped} ignoré${r.skipped > 1 ? "s" : ""} (doublons ou lignes sans nom)` : ""}.${parsed.unknown.length ? ` Colonnes non reprises : ${parsed.unknown.join(", ")}.` : ""}`,
    at: Date.now(),
  };
}

export async function saveTemplateAction(_p: ActState, form: FormData): Promise<ActState> {
  await admin("prospection");
  const f = formToObject(form);
  if (!f.body?.trim()) return { errors: { body: "Le message est vide." } };
  await saveTemplate({ key: f.key, label: f.label?.trim() || f.key, channel: f.channel === "email" ? "email" : "whatsapp", subject: f.subject?.trim() || undefined, body: f.body.trim() });
  revalidatePath("/admin/prospection", "layout");
  return { ok: "Modèle enregistré.", at: Date.now() };
}
