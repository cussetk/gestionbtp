/**
 * Invariant de sécurité : le cloisonnement entre entreprises repose sur withTenant()
 * (rôle app_tenant + RLS). Le rôle applicatif Neon contourne la RLS (BYPASSRLS), donc toute
 * requête faite via getDb() — en dehors de withTenant() — n'est PAS filtrée par entreprise :
 * son WHERE est la seule protection.
 *
 * Ce test échoue si une NOUVELLE fonction interroge une table « entreprise » (soumise à la RLS)
 * via getDb() sans passer par withTenant(). Les seules exceptions tolérées sont auditées
 * ci-dessous : elles filtrent par un jeton non devinable, puis rebasculent dans withTenant(),
 * ou n'utilisent qu'un identifiant déjà de confiance (issu d'un document de l'entreprise).
 *
 * Si ce test casse : soit passer la requête dans withTenant(orgId), soit — si c'est volontaire
 * et sûr (lien public à jeton) — l'ajouter à EXCEPTIONS_AUDITEES avec sa justification.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..");

// Fonctions revues le 2026-12-19, sûres malgré getDb() sur une table entreprise :
const EXCEPTIONS_AUDITEES = new Set([
  "documents.ts::resolveShare", // recherche par shareTokenHash (jeton 192 bits), puis withTenant(orgId)
  "purchases.ts::sharedOrderPdf", // idem : jeton de partage, puis renderOrderPdf -> withTenant(orgId)
  "documents.ts::notifyQuoteSigned", // lit clients par doc.clientId (déjà de confiance, issu du doc de l'org)
]);

function sqlTablesFromMigrations(): Set<string> {
  const dir = path.join(ROOT, "src/db/migrations");
  const names = new Set<string>();
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
    const sql = readFileSync(path.join(dir, f), "utf8");
    for (const m of sql.matchAll(/enable_tenant_rls\('([a-z_]+)'\)/g)) names.add(m[1]);
  }
  return names;
}

function constToTable(): Map<string, string> {
  const s = readFileSync(path.join(ROOT, "src/db/schema.ts"), "utf8");
  const map = new Map<string, string>();
  for (const m of s.matchAll(/export const (\w+)\s*=\s*pgTable\(\s*"([a-z_]+)"/g)) map.set(m[1], m[2]);
  return map;
}

function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".ts") || e.name.endsWith(".tsx")) out.push(p);
    }
  };
  walk(path.join(ROOT, "src/server"));
  walk(path.join(ROOT, "src/app"));
  return out;
}

describe("cloisonnement entreprises (withTenant / RLS)", () => {
  it("aucune requête getDb() non auditée sur une table soumise à la RLS", () => {
    const tenantTables = sqlTablesFromMigrations();
    const map = constToTable();
    const tenantConsts = new Set([...map].filter(([, t]) => tenantTables.has(t)).map(([c]) => c));
    expect(tenantTables.size).toBeGreaterThan(30); // garde-fou : la liste a bien été lue

    const offenders: string[] = [];
    for (const file of sourceFiles()) {
      const s = readFileSync(file, "utf8");
      const rx = /(?:export\s+)?(?:async\s+)?function\s+(\w+)([\s\S]*?)(?=\n(?:export\s+)?(?:async\s+)?function\s|\n?$)/g;
      for (const m of s.matchAll(rx)) {
        const [, name, body] = m;
        if (!body.includes("getDb()") || body.includes("withTenant(")) continue;
        const refs = [...body.matchAll(/\.(?:from|update|insert|delete)\(\s*(\w+)\b/g)].map((r) => r[1]);
        if (refs.some((r) => tenantConsts.has(r))) {
          const key = `${path.basename(file)}::${name}`;
          if (!EXCEPTIONS_AUDITEES.has(key)) offenders.push(`${key}  (tables: ${refs.filter((r) => tenantConsts.has(r)).join(", ")})`);
        }
      }
    }
    expect(offenders, `Requêtes getDb() sur une table entreprise sans withTenant :\n${offenders.join("\n")}`).toEqual([]);
  });
});
