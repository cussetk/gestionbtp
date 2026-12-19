/**
 * Session côté Next.js : cookie, gardes des pages et contexte d'appel des services.
 */
import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminCan, type AdminCap } from "@/lib/admin-roles";
import { twoFactorRequired } from "@/server/admin-security";
import { getSessionContext, SESSION_DAYS, type SessionContext } from "@/server/auth";
import { can, type Permission } from "@/lib/permissions";
import type { Ctx } from "@/server/clients";

export const SESSION_COOKIE = "session";

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function readSessionToken() {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/** Session courante (dédupliquée sur la requête), ou null. */
export const currentSession = cache(async (): Promise<SessionContext | null> => {
  return getSessionContext(await readSessionToken());
});

/** Exige une session (quel que soit le statut de l'espace). */
export async function requireSession(): Promise<SessionContext> {
  const session = await currentSession();
  if (!session) redirect("/connexion");
  return session;
}

/** Exige une session sur un espace validé par le gestionnaire. */
export async function requireActiveSession(): Promise<SessionContext> {
  const session = await requireSession();
  if (session.orgStatus !== "active") redirect("/en-attente");
  if (session.trial.kind === "expired") redirect("/abonnement");
  return session;
}

/** Exige un droit ; sinon page « accès refusé ». */
export async function requirePermission(permission: Permission): Promise<SessionContext> {
  const session = await requireActiveSession();
  if (!can(session, permission)) redirect(`/acces-refuse?droit=${encodeURIComponent(permission)}`);
  return session;
}

/** Exige le statut de gestionnaire de la plateforme. */
export async function requirePlatformAdmin(): Promise<SessionContext> {
  const session = await requireSession();
  if (!session.isPlatformAdmin) redirect("/acces-refuse");
  return session;
}

/**
 * Gestionnaire de la plateforme, avec sa double authentification vérifiée pour cette session
 * (si elle est active ou exigée) et, en option, le droit demandé par son rôle.
 */
export async function requireAdmin(cap?: AdminCap): Promise<SessionContext & { admin: NonNullable<SessionContext["admin"]> }> {
  const session = await requirePlatformAdmin();
  const admin = session.admin;
  if (!admin) redirect("/acces-refuse");
  if (admin.twoFactor && !admin.verified) redirect("/admin/verification");
  if (!admin.twoFactor && (await twoFactorRequired())) redirect("/admin/verification");
  if (cap && !adminCan(admin.role, cap)) redirect("/admin?refuse=1");
  return { ...session, admin };
}

/** Contexte d'appel des services métier. */
export function toCtx(session: SessionContext): Ctx {
  return { orgId: session.orgId, userId: session.userId, permissions: session.permissions };
}

export { SESSION_DAYS };
