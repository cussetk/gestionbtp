/**
 * Membres d'une entreprise (noms seulement). La table des comptes n'est pas lisible sous le rôle
 * restreint : lecture avec la connexion principale, toujours filtrée par l'entreprise.
 */
import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { memberships, users } from "@/db/schema";

export async function memberNames(orgId: string, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((v): v is string => !!v))];
  if (unique.length === 0) return new Map();
  const db = await getDb();
  const rows = await db
    .select({ id: users.id, name: users.fullName })
    .from(users)
    .innerJoin(memberships, and(eq(memberships.userId, users.id), eq(memberships.orgId, orgId)))
    .where(inArray(users.id, unique));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** Équipe (pour affecter les interventions). */
export async function teamOptions(orgId: string): Promise<{ id: string; name: string }[]> {
  const db = await getDb();
  return db
    .select({ id: users.id, name: users.fullName })
    .from(users)
    .innerJoin(memberships, and(eq(memberships.userId, users.id), eq(memberships.orgId, orgId), eq(memberships.active, true)))
    .orderBy(asc(users.fullName));
}

/** Noms de tous les membres, y compris désactivés (historique). */
export async function allMemberNames(orgId: string): Promise<Map<string, string>> {
  const db = await getDb();
  const rows = await db
    .select({ id: users.id, name: users.fullName })
    .from(users)
    .innerJoin(memberships, and(eq(memberships.userId, users.id), eq(memberships.orgId, orgId)));
  return new Map(rows.map((r) => [r.id, r.name]));
}
