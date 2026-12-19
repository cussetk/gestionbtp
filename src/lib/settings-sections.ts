/** Rubriques des réglages (partagé entre le menu et la page d'accueil). */
import type { IconName } from "@/components/ui";

export const SETTINGS_SECTIONS: { href: string; label: string; hint: string; icon: IconName }[] = [
  { href: "/reglages", label: "Vue d'ensemble", hint: "Ce qui manque pour des documents conformes", icon: "check" },
  { href: "/reglages/entreprise", label: "Entreprise", hint: "Identité légale, siège, assurance décennale", icon: "building" },
  { href: "/reglages/tva", label: "TVA", hint: "Régime et taux proposés sur les lignes", icon: "receipt" },
  { href: "/reglages/numerotation", label: "Numérotation", hint: "Format des numéros de devis et factures", icon: "doc" },
  { href: "/reglages/documents", label: "Mise en page", hint: "Logo, couleurs, modèle des documents", icon: "edit" },
  { href: "/reglages/paiement", label: "Paiement et CGV", hint: "Échéances, pénalités, IBAN, conditions de vente", icon: "key" },
  { href: "/reglages/primes", label: "Primes et aides", hint: "Agir Plus, CEE… : montant, délai de versement, mentions", icon: "tag" },
  { href: "/reglages/abonnement", label: "Mon abonnement", hint: "Formule ClimTerrain, factures, moyen de paiement", icon: "badge" },
  { href: "/premiers-pas", label: "Premiers pas", hint: "Les étapes pour bien démarrer, cochées automatiquement", icon: "book" },
  { href: "/reprise", label: "Reprise de l'historique", hint: "Devis et factures d'EBP ou d'Excel : clients, impayés, parc, entretiens", icon: "upload" },
];
