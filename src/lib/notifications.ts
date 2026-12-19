/**
 * Catalogue des notifications : qui les reçoit, sur quels canaux par défaut, et les règles
 * (heures calmes) partagées par le serveur et l'écran de réglages.
 */
import type { Permission } from "./permissions";
import type { AdminCap } from "./admin-roles";

export type NotificationChannel = "push" | "email";

export type NotificationPrefs = {
  /** Par type : canaux activés (absent = valeur par défaut du type). */
  types?: Record<string, Partial<Record<NotificationChannel, boolean>>>;
  /** Heures calmes, en heure locale : pas de notification sur le téléphone entre début et fin. */
  quiet?: { from: number; to: number } | null;
};

export type NotificationGroup = "terrain" | "bureau" | "equipe" | "annonces" | "gestionnaire";

export type NotificationType = {
  key: string;
  group: NotificationGroup;
  label: string;
  hint: string;
  /** Destinataires : droit requis dans l'entreprise, ou droit dans l'espace gestionnaire. */
  permission?: Permission;
  adminCap?: AdminCap;
  /** Concerne seulement la personne visée (technicien affecté, salarié qui a demandé). */
  personal?: boolean;
  /** Réservé au patron (trophées : chiffre d'affaires). */
  ownerOnly?: boolean;
  /** Ne peut pas être coupé sur le téléphone (messages de service). */
  locked?: boolean;
  defaults: Record<NotificationChannel, boolean>;
};

export const NOTIFICATION_GROUPS: Record<NotificationGroup, string> = {
  terrain: "Mes interventions",
  bureau: "Devis, factures et contrats",
  equipe: "Équipe et matériel",
  annonces: "Messages de ClimTerrain",
  gestionnaire: "Espace gestionnaire",
};

export const NOTIFICATION_TYPES: NotificationType[] = [
  { key: "intervention_assignee", group: "terrain", label: "Nouvelle intervention pour moi", hint: "Quand on vous affecte une intervention.", personal: true, defaults: { push: true, email: false } },
  { key: "intervention_modifiee", group: "terrain", label: "Intervention déplacée ou annulée", hint: "Changement de date, d'heure, ou annulation.", personal: true, defaults: { push: true, email: false } },
  { key: "demain", group: "terrain", label: "Mes interventions de demain", hint: "La veille vers 18 h, avec un rappel de préparer la journée.", personal: true, defaults: { push: true, email: false } },
  { key: "devis_signe", group: "bureau", label: "Devis signé par un client", hint: "Signé en ligne par le client, ou enregistré par un collègue.", permission: "devis.voir", defaults: { push: true, email: true } },
  { key: "facture_retard", group: "bureau", label: "Facture en retard de paiement", hint: "Le lendemain de l'échéance, une seule fois par facture.", permission: "factures.voir", defaults: { push: true, email: false } },
  { key: "contrat_renouveler", group: "bureau", label: "Contrat d'entretien à renouveler", hint: "30 jours avant la fin du contrat.", permission: "contrats.gerer", defaults: { push: true, email: false } },
  { key: "conge_demande", group: "equipe", label: "Demande de congé à valider", hint: "Quand un membre de l'équipe demande un congé.", permission: "rh.gerer", defaults: { push: true, email: false } },
  { key: "conge_decision", group: "equipe", label: "Réponse à ma demande de congé", hint: "Congé accepté ou refusé.", personal: true, defaults: { push: true, email: false } },
  { key: "document_expire", group: "equipe", label: "Pièce d'un salarié ou sous-traitant qui expire", hint: "30 jours avant, puis le jour même (permis, attestation URSSAF…).", permission: "rh.gerer", defaults: { push: true, email: false } },
  { key: "materiel_retour", group: "equipe", label: "Matériel à récupérer", hint: "Fin de mise à disposition sur un chantier.", permission: "materiel.gerer", defaults: { push: true, email: false } },
  { key: "trophee", group: "bureau", label: "Trophée obtenu", hint: "Palier de chiffre d'affaires ou trophée de qualité.", ownerOnly: true, defaults: { push: true, email: false } },
  { key: "annonce_service", group: "annonces", label: "Service (maintenance, incident)", hint: "Toujours envoyé : informations importantes sur le logiciel.", locked: true, defaults: { push: true, email: true } },
  { key: "annonce_nouveaute", group: "annonces", label: "Nouveautés", hint: "Nouveaux modules et améliorations.", defaults: { push: true, email: false } },
  { key: "annonce_partenaire", group: "annonces", label: "Offres des partenaires", hint: "Fournisseurs et fabricants partenaires de ClimTerrain.", defaults: { push: true, email: true } },
  { key: "annonce_information", group: "annonces", label: "Informations", hint: "Actualités utiles au métier (réglementation, aides…).", defaults: { push: true, email: false } },
  { key: "admin_inscription", group: "gestionnaire", label: "Nouvelle demande d'essai", hint: "Un climaticien vient de créer son espace.", adminCap: "entreprises", defaults: { push: true, email: false } },
  { key: "admin_demande_abonnement", group: "gestionnaire", label: "Demande d'abonnement", hint: "Un client clique « Je veux continuer ».", adminCap: "entreprises", defaults: { push: true, email: false } },
  { key: "admin_essai_fin", group: "gestionnaire", label: "Essai qui se termine", hint: "3 jours avant la fin de l'essai.", adminCap: "entreprises", defaults: { push: true, email: false } },
  { key: "admin_paiement", group: "gestionnaire", label: "Paiement reçu ou impayé", hint: "Abonnement payé, échec de paiement, résiliation.", adminCap: "abonnements", defaults: { push: true, email: true } },
  { key: "admin_decroche", group: "gestionnaire", label: "Compte qui décroche", hint: "Un client payant passe « à risque ».", adminCap: "entreprises", defaults: { push: true, email: false } },
];

export function notificationType(key: string): NotificationType | undefined {
  return NOTIFICATION_TYPES.find((t) => t.key === key);
}

/** Canal activé pour ce type, selon les choix de la personne ou la valeur par défaut. */
export function channelEnabled(prefs: NotificationPrefs | null | undefined, type: string, channel: NotificationChannel): boolean {
  const t = notificationType(type);
  if (t?.locked && channel === "push") return true;
  const own = prefs?.types?.[type]?.[channel];
  return own ?? t?.defaults[channel] ?? false;
}

export const DEFAULT_QUIET = { from: 21, to: 7 } as const;

export function quietHours(prefs: NotificationPrefs | null | undefined): { from: number; to: number } | null {
  if (prefs?.quiet === null) return null;
  return prefs?.quiet ?? DEFAULT_QUIET;
}

/** Heure locale (0–23) d'un instant dans un fuseau. */
export function localHour(at: Date, tz: string): number {
  const h = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: tz }).formatToParts(at).find((p) => p.type === "hour")?.value;
  return Number(h ?? 0) % 24;
}

/** Vrai si l'heure locale tombe dans les heures calmes (plage qui peut passer minuit). */
export function inQuietHours(prefs: NotificationPrefs | null | undefined, at: Date, tz: string): boolean {
  const q = quietHours(prefs);
  if (!q || q.from === q.to) return false;
  const h = localHour(at, tz);
  return q.from < q.to ? h >= q.from && h < q.to : h >= q.from || h < q.to;
}

/** Appareil reconnu d'après le navigateur, pour la liste « Mes appareils ». */
export function deviceLabel(ua: string | null | undefined): string {
  const s = ua ?? "";
  if (/iPhone/.test(s)) return "iPhone";
  if (/iPad/.test(s)) return "iPad";
  if (/Android/.test(s)) return "Android";
  if (/Macintosh/.test(s)) return "Mac";
  if (/Windows/.test(s)) return "PC Windows";
  return "Navigateur";
}

/** Types qui concernent cette personne (selon ses droits et son rôle de gestionnaire). */
export function typesFor(s: { permissions: readonly string[]; adminRole: AdminCapHolder | null; isSubcontractor?: boolean; isOwner?: boolean }): NotificationType[] {
  return NOTIFICATION_TYPES.filter((t) => {
    if (t.adminCap) return !!s.adminRole && s.adminRole(t.adminCap);
    if (t.ownerOnly) return !!s.isOwner;
    if (t.permission) return s.permissions.includes(t.permission);
    if (t.group === "terrain") return s.permissions.includes("interventions.realiser") || s.permissions.includes("planning.tous");
    if (t.key === "conge_decision") return !s.isSubcontractor;
    return true;
  });
}

type AdminCapHolder = (cap: AdminCap) => boolean;
