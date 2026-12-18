/**
 * Autorisations des membres d'une entreprise.
 *
 * Le propriétaire a toujours tous les droits. Les autres membres reçoivent les droits
 * cochés par le propriétaire (ou par un membre ayant « Gérer l'équipe »).
 * Les droits des modules pas encore livrés sont déjà réglables : ils s'appliqueront
 * automatiquement à leur arrivée.
 */

export const PERMISSION_GROUPS = [
  {
    label: "Clients",
    permissions: [
      { key: "clients.voir", label: "Voir les clients et les sites", ready: true },
      { key: "clients.modifier", label: "Créer et modifier clients et sites", ready: true },
      { key: "clients.archiver", label: "Archiver des clients et des sites", ready: true },
    ],
  },
  {
    label: "Terrain",
    permissions: [
      { key: "interventions.realiser", label: "Réaliser ses interventions (rapport, photos, signature, fiche fluides)", ready: true },
      { key: "planning.tous", label: "Voir et organiser le planning de toute l'équipe", ready: true },
      { key: "parc.modifier", label: "Créer et modifier le parc d'équipements", ready: true },
      { key: "fluides.registre", label: "Tenir le registre des fluides (bouteilles, bilan annuel)", ready: true },
      { key: "materiel.gerer", label: "Gérer le matériel de l'entreprise et ses mises à disposition sur les chantiers", ready: true },
    ],
  },
  {
    label: "Entretien et relances",
    permissions: [
      { key: "contrats.gerer", label: "Gérer les contrats d'entretien (visites, factures périodiques)", ready: true },
      { key: "relances.envoyer", label: "Voir les opportunités et relancer les clients (WhatsApp, e-mail)", ready: true },
    ],
  },
  {
    label: "Ventes",
    permissions: [
      { key: "devis.voir", label: "Voir les devis", ready: true },
      { key: "devis.modifier", label: "Créer et modifier des devis", ready: true },
      { key: "devis.envoyer", label: "Valider et envoyer les devis", ready: true },
      { key: "factures.voir", label: "Voir les factures", ready: true },
      { key: "factures.emettre", label: "Émettre des factures et des avoirs", ready: true },
    ],
  },
  {
    label: "Catalogue, achats et stock",
    permissions: [
      { key: "catalogue.voir", label: "Consulter le catalogue (articles et prix de vente)", ready: true },
      { key: "catalogue.modifier", label: "Créer et modifier les articles et les prix de vente", ready: true },
      { key: "prix.achat", label: "Voir les prix d'achat et les marges, importer les grilles fournisseurs", ready: true },
      { key: "achats.gerer", label: "Fournisseurs, bons de commande, factures d'achat", ready: true },
      { key: "stock.gerer", label: "Gérer le stock, les numéros de série et les sorties chantier", ready: true },
      { key: "chantiers.rentabilite", label: "Voir la rentabilité des chantiers, saisir leurs coûts et les coûts horaires", ready: true },
    ],
  },
  {
    label: "Administration",
    permissions: [
      { key: "tresorerie.gerer", label: "Voir et tenir la trésorerie (solde, encaissements et charges à venir)", ready: true },
      { key: "compta.acces", label: "Accéder à l'espace comptable (journaux, TVA, pointage, exports FEC)", ready: true },
      { key: "reglages.gerer", label: "Modifier les réglages (TVA, numérotation, mise en page…)", ready: true },
      { key: "equipe.gerer", label: "Inviter des membres et gérer leurs droits", ready: true },
      { key: "rh.gerer", label: "Dossiers RH : documents et attestations, congés, coûts horaires, registre du personnel", ready: true },
    ],
  },
] as const;

export type Permission = (typeof PERMISSION_GROUPS)[number]["permissions"][number]["key"];

export const ALL_PERMISSIONS: Permission[] = PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.key));

const LABELS = new Map<string, string>(PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => [p.key, p.label])));

export function permissionLabel(key: string): string {
  return LABELS.get(key) ?? key;
}

export function isPermission(value: string): value is Permission {
  return LABELS.has(value);
}

/** Profils proposés pour aller vite ; le propriétaire peut ensuite cocher/décocher. */
export const PRESETS: { key: string; label: string; permissions: Permission[] }[] = [
  {
    key: "technicien",
    label: "Technicien",
    permissions: ["clients.voir", "clients.modifier", "catalogue.voir", "interventions.realiser", "parc.modifier", "fluides.registre"],
  },
  {
    key: "secretariat",
    label: "Secrétariat / bureau",
    permissions: [
      "clients.voir",
      "clients.modifier",
      "catalogue.voir",
      "catalogue.modifier",
      "planning.tous",
      "devis.voir",
      "devis.modifier",
      "devis.envoyer",
      "factures.voir",
      "factures.emettre",
      "achats.gerer",
      "stock.gerer",
      "contrats.gerer",
      "relances.envoyer",
      "materiel.gerer",
    ],
  },
  {
    key: "comptable",
    label: "Comptable",
    permissions: ["clients.voir", "catalogue.voir", "devis.voir", "factures.voir", "prix.achat", "chantiers.rentabilite", "tresorerie.gerer", "compta.acces"],
  },
  {
    key: "administrateur",
    label: "Administrateur (tous les droits)",
    permissions: ALL_PERMISSIONS,
  },
];

/** Droits effectifs d'un membre. */
export function effectivePermissions(role: "proprietaire" | "membre", granted: readonly string[]): Permission[] {
  if (role === "proprietaire") return ALL_PERMISSIONS;
  return granted.filter(isPermission);
}

export class ForbiddenError extends Error {
  constructor(public permission?: Permission) {
    super(permission ? `Accès refusé : « ${permissionLabel(permission)} » n'est pas autorisé pour votre compte` : "Accès refusé");
  }
}

export function can(ctx: { permissions: readonly string[] }, permission: Permission): boolean {
  return ctx.permissions.includes(permission);
}

export function assertCan(ctx: { permissions: readonly string[] }, permission: Permission): void {
  if (!can(ctx, permission)) throw new ForbiddenError(permission);
}
