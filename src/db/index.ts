/**
 * Accès à la base.
 *
 *  - Production / préprod : Neon (Postgres hébergé dans l'UE), via DATABASE_URL.
 *  - Développement et tests : PGlite (vrai Postgres embarqué, aucun serveur, gratuit).
 *
 * Toute lecture/écriture de données métier DOIT passer par `withTenant(orgId, ...)` :
 * la transaction bascule sur le rôle `app_tenant` et pose l'entreprise courante,
 * et Postgres filtre alors lui-même chaque ligne (RLS). Un oubli de filtre dans le code
 * ne peut donc pas exposer les clients d'un autre climaticien.
 */
import path from "node:path";
import { sql, type ExtractTablesWithRelations } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT, PgTransaction } from "drizzle-orm/pg-core";
import * as schema from "./schema";

type Schema = typeof schema;
export type Db = PgDatabase<PgQueryResultHKT, Schema>;
export type Tx = PgTransaction<PgQueryResultHKT, Schema, ExtractTablesWithRelations<Schema>>;

const MIGRATIONS_DIR = path.join(process.cwd(), "src/db/migrations");

const globalForDb = globalThis as unknown as { __dbPromise?: Promise<Db> };

async function createDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;

  if (url && url.startsWith("postgres")) {
    const { Pool } = await import("@neondatabase/serverless");
    const { drizzle } = await import("drizzle-orm/neon-serverless");
    const pool = new Pool({ connectionString: url });
    const born = performance.now();
    pool.on("connect", () => perfLog(`connexion ouverte (instance âgée de ${Math.round(performance.now() - born)} ms)`));
    pool.on("error", (err: Error) => perfLog(`erreur de connexion : ${err.message}`));
    return drizzle({ client: pool, schema }) as unknown as Db;
  }

  // Dev / tests : Postgres embarqué. "memory://" = base jetable (tests).
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dataDir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".pglite");
  const client = new PGlite(dataDir);
  // DB_TRACE=1 : une ligne par requête (mesure du nombre d'allers-retours par page, en local).
  const logger = process.env.DB_TRACE === "1" ? { logQuery: (q: string) => console.log(`[sql] ${q.slice(0, 90).replace(/\s+/g, " ")}`) } : undefined;
  const db = drizzle({ client, schema, logger });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  return db as unknown as Db;
}

export function getDb(): Promise<Db> {
  if (!globalForDb.__dbPromise) {
    globalForDb.__dbPromise = createDb().catch((err) => {
      globalForDb.__dbPromise = undefined;
      throw err;
    });
  }
  return globalForDb.__dbPromise;
}

/** Surveillance (journal Vercel) : transactions lentes et ouvertures de connexion. */
const PERF = process.env.VERCEL === "1" || process.env.DB_PERF === "1";
/** Seules les opérations lentes sont notées (veille de la base, connexion bloquée…). */
export const SLOW_MS = 500;
export function perfLog(message: string) {
  if (PERF) console.log(`[db] ${message}`);
}

/** Exécute `fn` dans une transaction isolée sur l'entreprise `orgId`. */
export async function withTenant<T>(orgId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const t0 = performance.now();
  const db = await getDb();
  let t1 = 0;
  try {
    return await runTenant(db, orgId, fn, () => (t1 = performance.now()));
  } finally {
    if (performance.now() - t0 > SLOW_MS) perfLog(`transaction lente : attente ${Math.round((t1 || performance.now()) - t0)} ms, total ${Math.round(performance.now() - t0)} ms`);
  }
}

async function runTenant<T>(db: Db, orgId: string, fn: (tx: Tx) => Promise<T>, started: () => void): Promise<T> {
  return db.transaction(async (tx) => {
    started();
    // Une seule requête (au lieu de deux) : équivaut à SET LOCAL app.org_id + SET LOCAL ROLE.
    await tx.execute(sql`select set_config('app.org_id', ${orgId}, true), set_config('role', 'app_tenant', true)`);
    return fn(tx as Tx);
  });
}

export { schema };
