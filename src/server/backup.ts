/**
 * Sauvegarde quotidienne : une branche Neon « sauvegarde-AAAA-MM-JJ » par jour, copie instantanée
 * de la base de production (sans serveur de calcul, donc sans coût de calcul), gardée 7 jours.
 * Les données restent chez Neon, à Francfort.
 *
 * Nécessite NEON_API_KEY et NEON_PROJECT_ID (désactivé sinon). Déclenché par le cron Vercel.
 * Restauration : voir docs/SAUVEGARDE.md.
 */
import "server-only";

export const BACKUP_PREFIX = "sauvegarde-";
export const KEEP_DAYS = 7;
const API = "https://console.neon.tech/api/v2";

type Branch = { id: string; name: string; created_at: string; default?: boolean; protected?: boolean };
type Fetch = typeof fetch;

export class BackupError extends Error {}

export function backupConfig(): { apiKey: string; projectId: string } | null {
  const apiKey = process.env.NEON_API_KEY;
  const projectId = process.env.NEON_PROJECT_ID;
  return apiKey && projectId ? { apiKey, projectId } : null;
}

/**
 * Sauvegardes à supprimer : nom préfixé, créées il y a plus de KEEP_DAYS jours (à une heure près, l'heure
 * du cron variant un peu), jamais la branche principale. On garde ainsi KEEP_DAYS copies quotidiennes.
 */
export function expiredBackups(branches: Branch[], now: Date): Branch[] {
  const limit = now.getTime() - (KEEP_DAYS * 24 - 1) * 3_600_000;
  return branches.filter((b) => b.name.startsWith(BACKUP_PREFIX) && !b.default && !b.protected && new Date(b.created_at).getTime() < limit);
}

export type BackupResult = { created: string | null; alreadyDone: boolean; deleted: string[] };

export async function runDailyBackup(opts: { apiKey: string; projectId: string; now?: Date; fetchImpl?: Fetch }): Promise<BackupResult> {
  const now = opts.now ?? new Date();
  const f = opts.fetchImpl ?? fetch;
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await f(`${API}/projects/${opts.projectId}${path}`, {
      method,
      headers: { authorization: `Bearer ${opts.apiKey}`, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    if (!res.ok) throw new BackupError(`Neon ${method} ${path} : ${res.status} ${(await res.text()).slice(0, 300)}`);
    return res.json() as Promise<Record<string, unknown>>;
  };

  const list = (await call("GET", "/branches")) as { branches: Branch[] };
  // D'abord le ménage : l'offre gratuite limite le nombre de branches par projet.
  const deleted: string[] = [];
  for (const b of expiredBackups(list.branches, now)) {
    await call("DELETE", `/branches/${b.id}`);
    deleted.push(b.name);
  }
  const name = `${BACKUP_PREFIX}${now.toISOString().slice(0, 10)}`;
  const alreadyDone = list.branches.some((b) => b.name === name);
  let created: string | null = null;
  if (!alreadyDone) {
    // Sans « endpoints » : la branche n'a pas de serveur de calcul, elle ne fait que figer les données.
    await call("POST", "/branches", { branch: { name } });
    created = name;
  }
  return { created, alreadyDone, deleted };
}
