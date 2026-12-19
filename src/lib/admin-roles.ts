/**
 * Rôles de l'espace gestionnaire. Le propriétaire de la plateforme a tout ; le support suit les
 * entreprises et la prospection ; les finances suivent les abonnements et le chiffre d'affaires.
 */
export type AdminRole = "proprietaire" | "support" | "finances";

export type AdminCap =
  /** Voir les entreprises, leur santé, le journal. */
  | "entreprises"
  /** Valider, suspendre, changer la formule ou la fin d'essai. */
  | "entreprises.decider"
  /** Lien de mot de passe, notes de suivi. */
  | "support"
  /** Chiffre d'affaires, abonnements, paiements reçus. */
  | "abonnements"
  | "prospection"
  /** Ajouter ou retirer des gestionnaires, exiger la double authentification. */
  | "gestionnaires"
  | "demo";

export const ADMIN_ROLES: Record<AdminRole, { label: string; hint: string; caps: AdminCap[] }> = {
  proprietaire: {
    label: "Propriétaire",
    hint: "Tout, y compris les gestionnaires",
    caps: ["entreprises", "entreprises.decider", "support", "abonnements", "prospection", "gestionnaires", "demo"],
  },
  support: { label: "Support", hint: "Entreprises, aide aux clients, prospection", caps: ["entreprises", "support", "prospection", "demo"] },
  finances: { label: "Finances", hint: "Chiffre d'affaires, abonnements, paiements", caps: ["entreprises", "abonnements"] },
};

export function adminCan(role: AdminRole | null | undefined, cap: AdminCap): boolean {
  return !!role && ADMIN_ROLES[role].caps.includes(cap);
}
