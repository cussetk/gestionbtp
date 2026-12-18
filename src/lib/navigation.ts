/**
 * Navigation de l'application, groupée comme la journée d'un climaticien.
 * Une rubrique « ready: false » est affichée grisée (bientôt) pour que rien ne soit caché.
 */
import type { Permission } from "./permissions";
import type { IconName } from "@/components/ui";

export type NavItem = {
  href: string;
  label: string;
  /** Libellé court pour le menu compact des tablettes en portrait. */
  short?: string;
  icon: IconName;
  ready: boolean;
  /** Droit nécessaire pour voir la rubrique (sinon visible par tous). */
  permission?: Permission;
  /** Visible si l'un de ces droits est accordé. */
  anyOf?: Permission[];
  /** Préfixes d'URL considérés comme « dans » la rubrique. */
  match?: string[];
};

export type NavSection = { label: string; items: NavItem[] };

export const NAV: NavSection[] = [
  {
    label: "Pilotage",
    items: [
      { href: "/tableau-de-bord", label: "Tableau de bord", short: "Accueil", icon: "home", ready: true, anyOf: ["devis.voir", "factures.voir", "tresorerie.gerer", "chantiers.rentabilite"] },
      { href: "/pipeline", label: "Pipeline des devis", short: "Pipeline", icon: "funnel", ready: true, permission: "devis.voir" },
      { href: "/tresorerie", label: "Trésorerie", icon: "wallet", ready: true, permission: "tresorerie.gerer" },
    ],
  },
  {
    label: "Commercial",
    items: [
      { href: "/clients", label: "Clients", icon: "users", ready: true, permission: "clients.voir", match: ["/clients", "/sites"] },
      { href: "/devis", label: "Devis", icon: "doc", ready: true, permission: "devis.voir", match: ["/devis"] },
      { href: "/factures", label: "Factures", icon: "receipt", ready: true, permission: "factures.voir", match: ["/factures"] },
      { href: "/relances", label: "Relances", icon: "whatsapp", ready: true, permission: "relances.envoyer" },
      { href: "/catalogue", label: "Catalogue", icon: "tag", ready: true, permission: "catalogue.voir" },
    ],
  },
  {
    label: "Terrain",
    items: [
      { href: "/planning", label: "Planning", icon: "calendar", ready: true, anyOf: ["planning.tous", "interventions.realiser"], match: ["/planning", "/interventions"] },
      { href: "/parc", label: "Parc", icon: "box", ready: true, permission: "clients.voir" },
      { href: "/contrats", label: "Contrats d'entretien", short: "Contrats", icon: "clock", ready: true, permission: "contrats.gerer" },
      { href: "/fluides", label: "Fluides", icon: "drop", ready: true, permission: "fluides.registre" },
      { href: "/materiel", label: "Matériel", icon: "tool", ready: true, anyOf: ["materiel.gerer", "planning.tous"] },
    ],
  },
  {
    label: "Achats",
    items: [
      { href: "/fournisseurs", label: "Fournisseurs", short: "Fournis.", icon: "building", ready: true, permission: "achats.gerer" },
      { href: "/commandes", label: "Commandes", short: "Cdes", icon: "truck", ready: true, permission: "achats.gerer" },
      { href: "/factures-achat", label: "Factures d'achat", short: "Achats", icon: "receipt", ready: true, permission: "achats.gerer" },
      { href: "/stock", label: "Stock", icon: "archive", ready: true, permission: "stock.gerer" },
    ],
  },
  {
    label: "Gestion",
    items: [
      { href: "/chantiers", label: "Chantiers", icon: "chart", ready: true, permission: "chantiers.rentabilite" },
      { href: "/comptabilite", label: "Comptabilité", short: "Compta", icon: "book", ready: true, permission: "compta.acces" },
      { href: "/equipe", label: "Mon équipe", short: "Équipe", icon: "badge", ready: true, permission: "equipe.gerer" },
      { href: "/documents", label: "Documents", short: "Docs", icon: "shield", ready: true, anyOf: ["rh.gerer", "materiel.gerer"] },
      { href: "/mon-espace", label: "Mon espace", short: "Moi", icon: "user", ready: true },
      { href: "/reglages", label: "Réglages", icon: "settings", ready: true, permission: "reglages.gerer" },
    ],
  },
];

export function visibleNav(permissions: readonly string[]): NavSection[] {
  return NAV.map((s) => ({
    ...s,
    items: s.items.filter((i) => (!i.permission || permissions.includes(i.permission)) && (!i.anyOf || i.anyOf.some((p) => permissions.includes(p)))),
  })).filter((s) => s.items.length > 0);
}

export function isActive(item: Pick<NavItem, "href" | "match">, pathname: string): boolean {
  return (item.match ?? [item.href]).some((m) => pathname === m || pathname.startsWith(`${m}/`));
}
