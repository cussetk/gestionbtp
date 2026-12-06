/**
 * Offre commerciale affichée sur la page de vente et en fin d'essai.
 * `monthlyPriceHt` en euros : null tant que le tarif n'est pas arrêté (la page l'indique alors sans chiffre).
 */
export const OFFER = {
  monthlyPriceHt: null as number | null,
  /** Précision affichée sous le prix (ex. « par entreprise, utilisateurs illimités »). */
  priceNote: "par entreprise, sans engagement",
  /** Contact pour les questions avant l'essai (WhatsApp, au format international sans +). */
  whatsapp: "" as string,
  /** Prénom du créateur, cité dans le bloc « Qui est derrière » (vide = « son créateur »). */
  founderName: "Kévin",
};
