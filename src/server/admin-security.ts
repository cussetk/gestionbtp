/**
 * Sécurité de l'espace gestionnaire : rôles, double authentification, journal des actions.
 */
import "server-only";
import QRCode from "qrcode";
import { and, desc, eq, gte, ilike, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { adminEvents, organizations, platformSettings, sessions, users } from "@/db/schema";
import { ADMIN_ROLES, adminCan, type AdminCap, type AdminRole } from "@/lib/admin-roles";
import { escapeLike } from "@/lib/text";
import { decryptSecret, encryptSecret, generateRecoveryCodes, generateSecret, hashRecovery, otpauthUri, verifyTotp } from "./totp";

export class AdminSecurityError extends Error {}

export type AdminSession = { userId: string; role: AdminRole; tokenHash: string };

export function assertAdminCap(a: { role: AdminRole } | null | undefined, cap: AdminCap) {
  if (!a || !adminCan(a.role, cap)) throw new AdminSecurityError("Votre rôle de gestionnaire ne permet pas cette action.");
}

export async function logAdmin(adminUserId: string, action: string, detail?: string | null, orgId?: string | null) {
  const db = await getDb();
  await db.insert(adminEvents).values({ adminUserId, action, detail: detail ?? null, orgId: orgId ?? null });
}

// ─── Réglages de la plateforme ────────────────────────────────────────────

export async function getPlatformSetting<T>(key: string, fallback: T): Promise<T> {
  const db = await getDb();
  const [row] = await db.select().from(platformSettings).where(eq(platformSettings.key, key));
  return row ? (row.value as T) : fallback;
}

export async function setPlatformSetting(key: string, value: unknown) {
  const db = await getDb();
  await db
    .insert(platformSettings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: platformSettings.key, set: { value, updatedAt: new Date() } });
}

/** Double authentification exigée de tous les gestionnaires. */
export async function twoFactorRequired(): Promise<boolean> {
  return getPlatformSetting<boolean>("admin_2fa_required", false);
}

// ─── Double authentification ──────────────────────────────────────────────

/** Prépare l'activation : nouveau secret (pas encore actif) et QR code à scanner. */
export async function beginTwoFactor(userId: string): Promise<{ secret: string; qrSvg: string; uri: string }> {
  const db = await getDb();
  const [u] = await db.select({ email: users.email, enabled: users.totpEnabledAt }).from(users).where(eq(users.id, userId));
  if (!u) throw new AdminSecurityError("Compte introuvable.");
  if (u.enabled) throw new AdminSecurityError("La double authentification est déjà active.");
  const secret = generateSecret();
  await db.update(users).set({ totpSecret: encryptSecret(secret) }).where(eq(users.id, userId));
  const uri = otpauthUri(secret, u.email);
  const qrSvg = await QRCode.toString(uri, { type: "svg", margin: 1, width: 200, errorCorrectionLevel: "M" });
  return { secret, qrSvg, uri };
}

/** Activation commencée (secret enregistré, pas encore confirmé) : QR code à scanner. */
export async function pendingTwoFactor(userId: string): Promise<{ secret: string; qrSvg: string } | null> {
  const db = await getDb();
  const [u] = await db.select({ email: users.email, secret: users.totpSecret, enabled: users.totpEnabledAt }).from(users).where(eq(users.id, userId));
  if (!u?.secret || u.enabled) return null;
  const secret = decryptSecret(u.secret);
  const qrSvg = await QRCode.toString(otpauthUri(secret, u.email), { type: "svg", margin: 1, width: 200, errorCorrectionLevel: "M" });
  return { secret, qrSvg };
}

async function tooManyAttempts(userId: string): Promise<boolean> {
  const db = await getDb();
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(adminEvents)
    .where(and(eq(adminEvents.adminUserId, userId), eq(adminEvents.action, "2fa_echec"), gte(adminEvents.createdAt, new Date(Date.now() - 15 * 60_000))));
  return Number(n) >= 5;
}

/** Active la double authentification après un premier code juste : renvoie les codes de secours. */
export async function confirmTwoFactor(admin: AdminSession, code: string): Promise<string[]> {
  if (await tooManyAttempts(admin.userId)) throw new AdminSecurityError("Trop d'essais : réessayez dans 15 minutes.");
  const db = await getDb();
  const [u] = await db.select({ secret: users.totpSecret, enabled: users.totpEnabledAt }).from(users).where(eq(users.id, admin.userId));
  if (!u?.secret) throw new AdminSecurityError("Recommencez l'activation.");
  if (u.enabled) throw new AdminSecurityError("La double authentification est déjà active.");
  if (!verifyTotp(decryptSecret(u.secret), code)) {
    await logAdmin(admin.userId, "2fa_echec", "activation");
    throw new AdminSecurityError("Code incorrect : vérifiez l'heure du téléphone et saisissez le code affiché.");
  }
  const { codes, hashes } = generateRecoveryCodes();
  await db.update(users).set({ totpEnabledAt: new Date(), recoveryCodes: hashes }).where(eq(users.id, admin.userId));
  await db.update(sessions).set({ adminVerifiedAt: new Date() }).where(eq(sessions.tokenHash, admin.tokenHash));
  await logAdmin(admin.userId, "2fa_activee");
  return codes;
}

/** Code à la connexion : code de l'application, ou code de secours (utilisable une fois). */
export async function verifyAdminSession(admin: { userId: string; tokenHash: string }, code: string): Promise<{ usedRecovery: boolean; left: number }> {
  if (await tooManyAttempts(admin.userId)) throw new AdminSecurityError("Trop d'essais : réessayez dans 15 minutes.");
  const db = await getDb();
  const [u] = await db.select({ secret: users.totpSecret, enabled: users.totpEnabledAt, recovery: users.recoveryCodes }).from(users).where(eq(users.id, admin.userId));
  if (!u?.enabled || !u.secret) throw new AdminSecurityError("La double authentification n'est pas active.");
  let usedRecovery = false;
  let left = u.recovery.length;
  if (!verifyTotp(decryptSecret(u.secret), code)) {
    const h = hashRecovery(code);
    if (!u.recovery.includes(h)) {
      await logAdmin(admin.userId, "2fa_echec", "connexion");
      throw new AdminSecurityError("Code incorrect.");
    }
    const rest = u.recovery.filter((x) => x !== h);
    await db.update(users).set({ recoveryCodes: rest }).where(eq(users.id, admin.userId));
    usedRecovery = true;
    left = rest.length;
  }
  await db.update(sessions).set({ adminVerifiedAt: new Date() }).where(eq(sessions.tokenHash, admin.tokenHash));
  await logAdmin(admin.userId, "2fa_verifiee", usedRecovery ? `code de secours (${left} restant${left > 1 ? "s" : ""})` : null);
  return { usedRecovery, left };
}

/** Nouveaux codes de secours (les anciens ne marchent plus). */
export async function regenerateRecoveryCodes(admin: AdminSession): Promise<string[]> {
  const { codes, hashes } = generateRecoveryCodes();
  const db = await getDb();
  await db.update(users).set({ recoveryCodes: hashes }).where(eq(users.id, admin.userId));
  await logAdmin(admin.userId, "2fa_codes_regeneres");
  return codes;
}

/** Désactive la double authentification d'un gestionnaire (soi-même avec un code, ou un propriétaire pour un autre). */
export async function resetTwoFactor(admin: AdminSession, targetUserId: string, code?: string): Promise<void> {
  const db = await getDb();
  if (targetUserId === admin.userId) {
    if (await twoFactorRequired()) throw new AdminSecurityError("La double authentification est exigée pour tous les gestionnaires.");
    const [u] = await db.select({ secret: users.totpSecret }).from(users).where(eq(users.id, admin.userId));
    if (!u?.secret || !code || !verifyTotp(decryptSecret(u.secret), code)) throw new AdminSecurityError("Saisissez un code valide pour confirmer.");
  } else {
    assertAdminCap(admin, "gestionnaires");
  }
  await db.update(users).set({ totpSecret: null, totpEnabledAt: null, recoveryCodes: [] }).where(eq(users.id, targetUserId));
  await db.update(sessions).set({ adminVerifiedAt: null }).where(eq(sessions.userId, targetUserId));
  const [t] = await db.select({ name: users.fullName }).from(users).where(eq(users.id, targetUserId));
  await logAdmin(admin.userId, "2fa_reinitialisee", t?.name ?? null);
}

export async function setTwoFactorRequired(admin: AdminSession, required: boolean): Promise<void> {
  assertAdminCap(admin, "gestionnaires");
  const db = await getDb();
  const [me] = await db.select({ on: users.totpEnabledAt }).from(users).where(eq(users.id, admin.userId));
  if (required && !me?.on) throw new AdminSecurityError("Activez d'abord votre propre double authentification.");
  await setPlatformSetting("admin_2fa_required", required);
  await logAdmin(admin.userId, required ? "2fa_exigee" : "2fa_non_exigee");
}

// ─── Gestionnaires ────────────────────────────────────────────────────────

export async function listAdmins() {
  const db = await getDb();
  const rows = await db
    .select({ id: users.id, fullName: users.fullName, email: users.email, role: users.adminRole, twoFactor: users.totpEnabledAt, lastLoginAt: users.lastLoginAt, recovery: users.recoveryCodes })
    .from(users)
    .where(eq(users.isPlatformAdmin, true))
    .orderBy(users.fullName);
  return rows.map((r) => ({ ...r, role: (r.role ?? "proprietaire") as AdminRole, recoveryLeft: r.recovery.length }));
}

/** Donne l'accès gestionnaire à un compte ClimTerrain existant (il doit déjà avoir un compte). */
export async function addAdmin(admin: AdminSession, email: string, role: AdminRole): Promise<void> {
  assertAdminCap(admin, "gestionnaires");
  if (!(role in ADMIN_ROLES)) throw new AdminSecurityError("Rôle inconnu.");
  const db = await getDb();
  const [u] = await db.select({ id: users.id, isAdmin: users.isPlatformAdmin, name: users.fullName }).from(users).where(eq(users.email, email.trim().toLowerCase()));
  if (!u) throw new AdminSecurityError("Aucun compte ClimTerrain avec cet e-mail : la personne doit d'abord avoir un compte (invitée dans une entreprise, ou l'espace de démonstration).");
  if (u.isAdmin) throw new AdminSecurityError("Cette personne est déjà gestionnaire.");
  await db.update(users).set({ isPlatformAdmin: true, adminRole: role }).where(eq(users.id, u.id));
  await logAdmin(admin.userId, "gestionnaire_ajoute", `${u.name} (${ADMIN_ROLES[role].label})`);
}

async function ownersLeft(exceptId: string): Promise<number> {
  const db = await getDb();
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(users)
    .where(and(eq(users.isPlatformAdmin, true), sql`coalesce(${users.adminRole}, 'proprietaire') = 'proprietaire'`, sql`${users.id} <> ${exceptId}`));
  return Number(n);
}

export async function setAdminRole(admin: AdminSession, userId: string, role: AdminRole): Promise<void> {
  assertAdminCap(admin, "gestionnaires");
  if (!(role in ADMIN_ROLES)) throw new AdminSecurityError("Rôle inconnu.");
  if (role !== "proprietaire" && (await ownersLeft(userId)) === 0) throw new AdminSecurityError("Il faut garder au moins un propriétaire.");
  const db = await getDb();
  const [u] = await db.update(users).set({ adminRole: role }).where(and(eq(users.id, userId), eq(users.isPlatformAdmin, true))).returning({ name: users.fullName });
  if (!u) throw new AdminSecurityError("Gestionnaire introuvable.");
  await logAdmin(admin.userId, "gestionnaire_role", `${u.name} : ${ADMIN_ROLES[role].label}`);
}

export async function removeAdmin(admin: AdminSession, userId: string): Promise<void> {
  assertAdminCap(admin, "gestionnaires");
  if (userId === admin.userId) throw new AdminSecurityError("Vous ne pouvez pas retirer votre propre accès.");
  if ((await ownersLeft(userId)) === 0) throw new AdminSecurityError("Il faut garder au moins un propriétaire.");
  const db = await getDb();
  const [u] = await db.update(users).set({ isPlatformAdmin: false, adminRole: null }).where(eq(users.id, userId)).returning({ name: users.fullName, email: users.email });
  if (!u) throw new AdminSecurityError("Gestionnaire introuvable.");
  await db.update(sessions).set({ adminVerifiedAt: null }).where(eq(sessions.userId, userId));
  await logAdmin(admin.userId, "gestionnaire_retire", u.name);
  // L'amorçage par PLATFORM_ADMIN_EMAILS redonnerait l'accès à la prochaine connexion.
  const boot = (process.env.PLATFORM_ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase());
  if (boot.includes(u.email)) throw new AdminSecurityError("Accès retiré, mais cet e-mail est dans PLATFORM_ADMIN_EMAILS (Vercel) : retirez-le aussi, sinon l'accès reviendra à sa prochaine connexion.");
}

// ─── Journal ──────────────────────────────────────────────────────────────

export const ADMIN_ACTION_LABEL: Record<string, string> = {
  validation: "Espace validé",
  suspension: "Espace suspendu",
  "remise en attente": "Remis en attente",
  formule: "Formule changée",
  "fin d'essai": "Fin d'essai modifiée",
  note: "Note",
  "lien de réinitialisation du mot de passe": "Lien de mot de passe créé",
  abonnement_manuel: "Abonnement enregistré",
  abonnement_arrete: "Abonnement arrêté",
  paiement_enregistre: "Paiement enregistré",
  "2fa_activee": "Double authentification activée",
  "2fa_verifiee": "Connexion vérifiée (2FA)",
  "2fa_echec": "Code 2FA refusé",
  "2fa_reinitialisee": "Double authentification réinitialisée",
  "2fa_codes_regeneres": "Codes de secours renouvelés",
  "2fa_exigee": "2FA exigée pour tous",
  "2fa_non_exigee": "2FA plus exigée",
  gestionnaire_ajoute: "Gestionnaire ajouté",
  gestionnaire_role: "Rôle modifié",
  gestionnaire_retire: "Gestionnaire retiré",
  prospect_converti: "Prospect relié à un espace",
  annonce_envoyee: "Annonce envoyée",
  annonce_programmee: "Annonce programmée",
  annonce_retiree: "Annonce retirée",
  segment_enregistre: "Segment enregistré",
};

export function actionLabel(a: string): string {
  return ADMIN_ACTION_LABEL[a] ?? a.replace(/_/g, " ");
}

export async function adminJournal(opts: { adminId?: string; q?: string; limit?: number } = {}) {
  const db = await getDb();
  const where: SQL[] = [];
  if (opts.adminId) where.push(eq(adminEvents.adminUserId, opts.adminId));
  if (opts.q) {
    const like = `%${escapeLike(opts.q)}%`;
    where.push(or(ilike(adminEvents.action, like), ilike(adminEvents.detail, like), ilike(organizations.name, like))!);
  }
  return db
    .select({ id: adminEvents.id, action: adminEvents.action, detail: adminEvents.detail, at: adminEvents.createdAt, orgId: adminEvents.orgId, orgName: organizations.name, adminName: users.fullName })
    .from(adminEvents)
    .leftJoin(organizations, eq(organizations.id, adminEvents.orgId))
    .leftJoin(users, eq(users.id, adminEvents.adminUserId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(adminEvents.createdAt))
    .limit(opts.limit ?? 200);
}
