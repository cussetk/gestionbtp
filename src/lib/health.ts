/**
 * Santé d'un compte client : utilise-t-il vraiment ClimTerrain ? Repère les entreprises qui
 * décrochent avant qu'elles ne résilient. Seulement des volumes, jamais le contenu.
 */
export type HealthInput = {
  lastLoginAt: Date | null;
  activeUsers30: number;
  members: number;
  /** Volumes des 30 derniers jours. */
  docsMonth: number;
  invoicesMonth: number;
  interventionsMonth: number;
  modules: string[];
  createdAt: Date;
  trialDaysLeft: number | null;
};

export type HealthLevel = "actif" | "a_surveiller" | "a_risque" | "nouveau";

export const HEALTH_LABEL: Record<HealthLevel, string> = {
  actif: "Actif",
  a_surveiller: "À surveiller",
  a_risque: "À risque",
  nouveau: "Démarrage",
};

export const MODULE_LABEL: Record<string, string> = {
  clients: "Clients",
  devis: "Devis",
  factures: "Factures",
  interventions: "Interventions",
  contrats: "Contrats d'entretien",
  achats: "Achats",
  tresorerie: "Trésorerie",
  equipe: "Équipe",
  materiel: "Matériel",
};

export function accountHealth(h: HealthInput, now = new Date()): { level: HealthLevel; reasons: string[] } {
  const days = (d: Date | null) => (d ? Math.floor((now.getTime() - d.getTime()) / 86_400_000) : null);
  const idle = days(h.lastLoginAt);
  const age = days(h.createdAt) ?? 0;
  const reasons: string[] = [];
  const usage = h.docsMonth + h.interventionsMonth;
  if (idle === null) reasons.push("Jamais connecté");
  else if (idle >= 14) reasons.push(`Aucune connexion depuis ${idle} jours`);
  else if (idle >= 7) reasons.push(`Dernière connexion il y a ${idle} jours`);
  if (usage === 0 && age >= 7) reasons.push("Aucun devis, facture ni intervention depuis 30 jours");
  if (h.modules.length <= 1 && age >= 7) reasons.push("Presque aucune fonction utilisée");
  if (h.trialDaysLeft != null && h.trialDaysLeft <= 3 && h.invoicesMonth === 0) reasons.push("Fin d'essai proche sans facture émise");
  if (h.members > 1 && h.activeUsers30 <= 1) reasons.push("L'équipe ne se connecte pas");

  if (age < 7 && (idle === null || idle < 7)) return { level: "nouveau", reasons };
  if (idle === null || idle >= 14 || (usage === 0 && age >= 14 && idle >= 7)) return { level: "a_risque", reasons };
  if (reasons.length > 0) return { level: "a_surveiller", reasons };
  return { level: "actif", reasons: [] };
}
