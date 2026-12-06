/**
 * Offre commerciale : affichée sur la page de vente et proposée en fin d'essai.
 * Montants en centimes HT. L'application ne bride pas encore les fonctions selon la formule :
 * l'essai donne accès à tout, la formule choisie est transmise au gestionnaire.
 */

export type BillingCycle = "mensuel" | "annuel";

export type PlanOffer = {
  key: "essentiel" | "pro" | "expert";
  name: string;
  /** Pour qui, en une ligne. */
  pitch: string;
  monthlyCents: number;
  usersIncluded: number;
  extraUserCents: number;
  /** Ce qu'ajoute la formule (la précédente est incluse). */
  features: string[];
  featured?: boolean;
};

/** Mois payés sur 12 en annuel (« 2 mois offerts »). */
export const ANNUAL_MONTHS_PAID = 10;

export const PLAN_OFFERS: PlanOffer[] = [
  {
    key: "essentiel",
    name: "Essentiel",
    pitch: "Pour le climaticien qui travaille seul",
    monthlyCents: 1990,
    usersIncluded: 1,
    extraUserCents: 1000,
    features: [
      "Devis, factures, acomptes et avoirs (PDF et Factur-X)",
      "Signature du client sur l'écran, envoi par WhatsApp",
      "Clients, sites et parc d'équipements",
      "Fiches d'intervention avec photos",
      "Registre des fluides et CERFA 15497",
      "Fonctionne sans réseau",
    ],
  },
  {
    key: "pro",
    name: "Pro",
    pitch: "Pour l'entreprise de 2 à 5 personnes",
    monthlyCents: 3990,
    usersIncluded: 3,
    extraUserCents: 700,
    featured: true,
    features: [
      "Contrats d'entretien et facturation périodique",
      "Planning d'équipe et droits par personne",
      "Relance des devis et des impayés",
      "Achats, commandes fournisseurs et stock",
      "Grilles de prix fournisseurs lues par l'IA",
      "Accès comptable et export FEC",
    ],
  },
  {
    key: "expert",
    name: "Expert",
    pitch: "Pour piloter l'entreprise et la faire grandir",
    monthlyCents: 7990,
    usersIncluded: 6,
    extraUserCents: 500,
    features: [
      "Trésorerie prévisionnelle sur 13 semaines",
      "Pointage bancaire et pré-comptabilité",
      "Marge par chantier",
      "Tableau de bord personnalisable",
      "Accompagnement prioritaire sur WhatsApp",
    ],
  },
];

export const OFFER = {
  /** WhatsApp au format international sans « + » (Guadeloupe : 590 suivi du numéro sans le 0). */
  whatsapp: "590690259039",
  /** Affichage du même numéro pour les humains. */
  phoneDisplay: "0690 25 90 39",
  founderName: "Kévin",
  /** Tarif bloqué pour les premières entreprises abonnées. */
  pioneerSeats: 10,
  /** Vidéo de présentation (VSL) : chemin dans public/ ou URL. Vide = visite animée des écrans. */
  vslSrc: "",
  vslPoster: "",
};

export function planByKey(key: string): PlanOffer | undefined {
  return PLAN_OFFERS.find((p) => p.key === key);
}

/** « 39,90 » */
export function euros(cents: number): string {
  return (cents / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function yearlyCents(plan: PlanOffer): number {
  return plan.monthlyCents * ANNUAL_MONTHS_PAID;
}

export function whatsappLink(text?: string): string {
  return `https://wa.me/${OFFER.whatsapp}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}
