/**
 * Opportunités et relances : types, modèles de messages et remplissage.
 * Rien n'est envoyé tout seul : l'application prépare le message, l'utilisateur l'envoie
 * depuis WhatsApp ou sa messagerie.
 */

export const OPPORTUNITY_KINDS = [
  { key: "entretien", label: "Entretien conseillé", hint: "Appareils posés ou entretenus il y a longtemps, sans contrat" },
  { key: "etancheite", label: "Contrôle d'étanchéité", hint: "Contrôle obligatoire à faire dans le mois ou en retard" },
  { key: "devis", label: "Devis sans réponse", hint: "Devis envoyés, ni acceptés ni refusés" },
  { key: "impaye", label: "Factures impayées", hint: "Échéance dépassée" },
  { key: "contrat", label: "Contrats à renouveler", hint: "Contrats sans tacite reconduction qui arrivent à échéance" },
] as const;
export type OpportunityKind = (typeof OPPORTUNITY_KINDS)[number]["key"];

export function opportunityKindLabel(k: string): string {
  return OPPORTUNITY_KINDS.find((x) => x.key === k)?.label ?? k;
}

export const DEFAULT_TEMPLATES: Record<OpportunityKind, string> = {
  entretien:
    "Bonjour {prenom}, ici {entreprise}. Votre climatisation ({appareils}) n'a pas été entretenue depuis {mois} mois. Un entretien régulier la garde efficace, économe et saine. Souhaitez-vous que l'on passe ? Nous pouvons vous proposer un créneau rapidement.",
  etancheite:
    "Bonjour {prenom}, ici {entreprise}. Le contrôle d'étanchéité obligatoire de votre installation ({appareils}) est à faire avant le {date}. Quel jour vous arrangerait pour notre passage ?",
  devis: "Bonjour {prenom}, ici {entreprise}. Avez-vous pu regarder notre devis n° {numero} de {montant} ? Je reste disponible pour toute question. Le devis : {lien}",
  impaye:
    "Bonjour {prenom}, ici {entreprise}. Sauf erreur de notre part, la facture n° {numero} de {montant}, échue le {date}, reste à régler. Vous pouvez la consulter ici : {lien}. Merci d'avance, et ne tenez pas compte de ce message si le règlement est déjà parti.",
  contrat: "Bonjour {prenom}, ici {entreprise}. Votre contrat d'entretien « {contrat} » arrive à échéance le {date}. Souhaitez-vous le renouveler pour une nouvelle période ?",
};

export const TEMPLATE_FIELDS = ["{prenom}", "{client}", "{entreprise}", "{appareils}", "{mois}", "{date}", "{numero}", "{montant}", "{lien}", "{contrat}"];

export function templateFor(kind: OpportunityKind, custom: unknown): string {
  const c = custom && typeof custom === "object" ? (custom as Record<string, unknown>)[kind] : null;
  return typeof c === "string" && c.trim() ? c : DEFAULT_TEMPLATES[kind];
}

/** Remplace les {champs} ; un champ sans valeur disparaît proprement. */
export function fillTemplate(template: string, values: Record<string, string | null | undefined>): string {
  return template
    .replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "")
    .replace(/ \(\)/g, "")
    .replace(/ : \./g, ".")
    .replace(/\s+([,.])/g, "$1")
    .replace(/ {2,}/g, " ")
    .trim();
}

/** Délai avant qu'une opportunité traitée ne revienne. */
export function snoozeDays(kind: OpportunityKind, action: "envoye" | "plus_tard", s: { quoteFollowUpDays: number; unpaidReminderDays: number }): number {
  if (action === "plus_tard") return 7;
  switch (kind) {
    case "devis":
      return s.quoteFollowUpDays;
    case "impaye":
      return s.unpaidReminderDays;
    case "etancheite":
      return 14;
    case "contrat":
      return 14;
    default:
      return 30;
  }
}

export function mailtoLink(email: string | null | undefined, subject: string, body: string): string | null {
  if (!email) return null;
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
