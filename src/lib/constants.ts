/**
 * Listes et libellés partagés, sans dépendance : importables par les composants du navigateur
 * sans embarquer zod (environ 70 Ko de moins à télécharger sur téléphone).
 */

export const PLANS = ["pilote", "essai", "payant", "gratuit", "demo"] as const;
export type Plan = (typeof PLANS)[number];
/** Formules qu'on peut attribuer à un vrai espace (« demo » est réservée à l'espace de démonstration). */
export const CUSTOMER_PLANS = PLANS.filter((p) => p !== "demo") as Exclude<Plan, "demo">[];

export const PAYMENT_METHODS = ["virement", "cheque", "especes", "carte", "prelevement", "prime"] as const;

export const PAYMENT_METHOD_LABELS: Record<(typeof PAYMENT_METHODS)[number], string> = {
  virement: "Virement",
  cheque: "Chèque",
  especes: "Espèces",
  carte: "Carte bancaire",
  prelevement: "Prélèvement",
  prime: "Versement de prime (organisme)",
};

export const PURCHASE_CATEGORIES = {
  materiel: "Matériel et fournitures",
  sous_traitance: "Sous-traitance",
  outillage: "Outillage",
  vehicule: "Véhicule et carburant",
  frais_generaux: "Frais généraux",
  autre: "Autre",
} as const;
