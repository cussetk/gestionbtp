/**
 * Tableau de bord : tuiles disponibles selon les droits, disposition choisie par chaque membre.
 */
import type { Permission } from "./permissions";

export type TileKey =
  | "ca"
  | "encaisse"
  | "a_encaisser"
  | "tresorerie"
  | "devis_a_valider"
  | "devis_en_attente"
  | "devis_a_facturer"
  | "signature"
  | "ca_12_mois"
  | "planning"
  | "relances"
  | "etancheite"
  | "contrats"
  | "chantiers"
  | "stock";

export type TileDef = { key: TileKey; label: string; hint: string; anyOf: Permission[]; wide?: boolean };

/** Ordre par défaut = ordre de cette liste. */
export const TILES: TileDef[] = [
  { key: "ca", label: "Facturé ce mois", hint: "Chiffre d'affaires HT, comparé au même mois l'an dernier", anyOf: ["factures.voir"] },
  { key: "encaisse", label: "Encaissé ce mois", hint: "Règlements clients enregistrés", anyOf: ["factures.voir"] },
  { key: "a_encaisser", label: "Reste à encaisser", hint: "Factures non soldées, dont en retard", anyOf: ["factures.voir"] },
  { key: "tresorerie", label: "Trésorerie", hint: "Solde estimé et point bas des 13 prochaines semaines", anyOf: ["tresorerie.gerer"] },
  { key: "devis_a_valider", label: "Devis à valider", hint: "Brouillons pas encore envoyés", anyOf: ["devis.voir"] },
  { key: "devis_en_attente", label: "Devis en attente", hint: "Envoyés, sans réponse du client", anyOf: ["devis.voir"] },
  { key: "devis_a_facturer", label: "Devis signés à facturer", hint: "Acceptés, facture finale pas encore émise", anyOf: ["devis.voir"] },
  { key: "signature", label: "Taux de signature", hint: "Devis signés parmi ceux émis ces 90 derniers jours", anyOf: ["devis.voir"] },
  { key: "ca_12_mois", label: "Facturé sur 12 mois", hint: "Chiffre d'affaires HT mois par mois", anyOf: ["factures.voir"], wide: true },
  { key: "planning", label: "Interventions du jour", hint: "Le planning d'aujourd'hui", anyOf: ["planning.tous", "interventions.realiser"], wide: true },
  { key: "relances", label: "Relances à faire", hint: "Entretiens, devis, impayés, contrats", anyOf: ["relances.envoyer"] },
  { key: "etancheite", label: "Contrôles d'étanchéité", hint: "À faire dans le mois ou en retard", anyOf: ["clients.voir"] },
  { key: "contrats", label: "Contrats d'entretien", hint: "Visites à planifier, factures à préparer", anyOf: ["contrats.gerer"] },
  { key: "chantiers", label: "Marge des chantiers", hint: "Chantiers en cours : vendu, coûts, marge", anyOf: ["chantiers.rentabilite"] },
  { key: "stock", label: "Stock à réapprovisionner", hint: "Articles sous le minimum", anyOf: ["stock.gerer"] },
];

export function tileDef(key: string): TileDef | undefined {
  return TILES.find((t) => t.key === key);
}

export function availableTiles(permissions: readonly string[]): TileDef[] {
  return TILES.filter((t) => t.anyOf.some((p) => permissions.includes(p)));
}

/** Tuiles affichées, dans l'ordre : celles choisies (et encore autorisées), sinon toutes celles autorisées. */
export function resolveLayout(saved: readonly string[] | null | undefined, permissions: readonly string[]): TileKey[] {
  const allowed = new Set(availableTiles(permissions).map((t) => t.key));
  if (!saved) return [...allowed];
  return saved.filter((k): k is TileKey => allowed.has(k as TileKey)).filter((k, i, a) => a.indexOf(k) === i);
}

/** Le tableau de bord est la page d'accueil de ceux qui suivent l'activité (pas des techniciens seuls). */
export function hasDashboard(permissions: readonly string[]): boolean {
  return ["devis.voir", "factures.voir", "tresorerie.gerer", "chantiers.rentabilite"].some((p) => permissions.includes(p));
}
