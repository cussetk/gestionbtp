/**
 * Documents de la bêta : identité de l'éditeur et sous-traitants ultérieurs.
 * Les champs « à compléter » s'affichent surlignés sur les pages publiques tant qu'ils sont vides.
 * Ces textes sont un point de départ : ils doivent être relus par un professionnel du droit.
 */

/** À changer à chaque modification de fond des trois documents (enregistrée à l'inscription). */
export const TERMS_VERSION = "beta-2026-12b";
export const TERMS_DATE = "5 décembre 2026";

export const EDITOR = {
  /** Nom ou raison sociale de l'éditeur (ex. « Kévin X, entrepreneur individuel » ou « SAS X »). */
  name: "",
  legalForm: "",
  siren: "",
  address: "",
  email: "",
  /** Directeur de la publication (personne physique). */
  publisher: "",
  /** Ressort du tribunal compétent (ville du siège). */
  court: "",
};

export type Subprocessor = { name: string; role: string; where: string; data: string; safeguard: string };

export const SUBPROCESSORS: Subprocessor[] = [
  {
    name: "Neon (groupe Databricks)",
    role: "Base de données",
    where: "Amazon Web Services, Francfort (Allemagne)",
    data: "Toutes les données de l'espace",
    safeguard: "Hébergement dans l'Union européenne ; société américaine, accord de traitement des données de Neon",
  },
  {
    name: "Vercel Inc.",
    role: "Hébergement de l'application",
    where: "Fonctions exécutées à Francfort (Allemagne) ; réseau de diffusion mondial",
    data: "Données en transit lors de l'utilisation ; journaux techniques",
    safeguard: "Société américaine certifiée Data Privacy Framework UE–États-Unis ; accord de traitement des données de Vercel",
  },
  {
    name: "Anthropic PBC",
    role: "Lecture des grilles de prix fournisseurs par l'IA (option)",
    where: "États-Unis",
    data: "Uniquement les documents fournisseurs que vous choisissez d'envoyer, aucune donnée de vos clients",
    safeguard: "Utilisé seulement si vous lancez une lecture ; données non utilisées pour entraîner les modèles",
  },
  {
    name: "Brevo (Sendinblue SAS)",
    role: "Envoi des e-mails de l'application",
    where: "Union européenne",
    data: "Adresse e-mail du destinataire et contenu du message (ex. alerte d'inscription)",
    safeguard: "Société française, données hébergées dans l'Union européenne",
  },
  {
    name: "IGN, Géoplateforme (service public)",
    role: "Positionnement des adresses de chantier sur la carte",
    where: "France",
    data: "Adresse du site, sans nom ni coordonnées du client",
    safeguard: "Service public français",
  },
  {
    name: "API Recherche d'entreprises (État)",
    role: "Préremplissage de l'identité d'une entreprise",
    where: "France",
    data: "Nom ou SIREN recherché",
    safeguard: "Service public français",
  },
];
