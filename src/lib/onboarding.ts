/**
 * Prise en main : les étapes que suit une nouvelle entreprise, dans l'ordre.
 *
 * Chaque étape se coche toute seule quand elle est faite pour de vrai (voir server/onboarding.ts) :
 * l'utilisateur n'a rien à cocher. Le même avancement sert à la carte « Premiers pas »,
 * aux e-mails d'accompagnement de l'essai et au suivi du gestionnaire.
 */
import { TRIAL_DAYS } from "./trial";

export type StepKey = "entreprise" | "clients" | "prix" | "devis" | "signature" | "facture" | "reglement" | "intervention" | "contrat" | "equipe";

export type StepDef = {
  key: StepKey;
  title: string;
  /** Pourquoi le faire, en une phrase. */
  why: string;
  action: { label: string; href: string };
  /** Autre chemin, plus rapide pour certains (ex. reprise EBP). */
  alt?: { label: string; href: string };
  minutes: number;
};

export const STEPS: StepDef[] = [
  {
    key: "entreprise",
    title: "Compléter votre entreprise",
    why: "SIRET, adresse, TVA et assurance décennale : sans elles, la loi interdit d'émettre devis et factures.",
    action: { label: "Compléter", href: "/reglages/entreprise" },
    minutes: 5,
  },
  {
    key: "clients",
    title: "Ajouter vos clients",
    why: "Le point de départ de tout : devis, interventions, parc et entretiens se rattachent au client.",
    action: { label: "Ajouter un client", href: "/clients/nouveau" },
    alt: { label: "Reprendre mon historique (EBP, Excel)", href: "/reprise" },
    minutes: 2,
  },
  {
    key: "prix",
    title: "Mettre vos prix au catalogue",
    why: "Climatiseurs, fournitures, main d'œuvre : vos devis se remplissent en quelques touches.",
    action: { label: "Importer une grille de prix", href: "/catalogue/importer" },
    alt: { label: "Ajouter un article", href: "/catalogue/nouveau" },
    minutes: 5,
  },
  {
    key: "devis",
    title: "Faire un premier devis",
    why: "Choisissez le client, ajoutez les lignes du catalogue, validez : le PDF est prêt.",
    action: { label: "Nouveau devis", href: "/devis/nouveau" },
    minutes: 3,
  },
  {
    key: "signature",
    title: "Faire signer un devis",
    why: "Envoyez le lien de signature par WhatsApp ou e-mail, ou faites signer sur le téléphone, sur place.",
    action: { label: "Devis à signer", href: "/devis?statut=a-signer" },
    minutes: 2,
  },
  {
    key: "facture",
    title: "Émettre une facture",
    why: "Un devis signé se facture en un clic ; un dépannage se facture directement.",
    action: { label: "Devis à facturer", href: "/devis?statut=a-facturer" },
    alt: { label: "Facture directe", href: "/factures/nouveau" },
    minutes: 2,
  },
  {
    key: "reglement",
    title: "Enregistrer un règlement",
    why: "Le reste dû, les relances et la trésorerie se mettent à jour tout seuls.",
    action: { label: "Factures à encaisser", href: "/factures?statut=a-encaisser" },
    minutes: 1,
  },
  {
    key: "intervention",
    title: "Planifier une intervention",
    why: "Pose, entretien ou dépannage : elle arrive sur le téléphone du technicien, avec l'adresse.",
    action: { label: "Nouvelle intervention", href: "/interventions/nouvelle" },
    minutes: 2,
  },
  {
    key: "contrat",
    title: "Créer un contrat d'entretien",
    why: "L'application vous rappelle quand planifier chaque visite et quand la facturer.",
    action: { label: "Nouveau contrat", href: "/contrats/nouveau" },
    minutes: 3,
  },
  {
    key: "equipe",
    title: "Inviter votre équipe",
    why: "Techniciens, secrétaire ou comptable : chacun ne voit que ce qui le concerne.",
    action: { label: "Inviter", href: "/equipe" },
    minutes: 2,
  },
];

export type StepState = { done: boolean; doneAt: string | null };
export type ProgressStep = StepDef & StepState;

export type Progress = {
  steps: ProgressStep[];
  done: number;
  total: number;
  /** Première étape pas encore faite, dans l'ordre. */
  next: ProgressStep | null;
  complete: boolean;
};

export function buildProgress(states: Partial<Record<StepKey, StepState>>): Progress {
  const steps = STEPS.map((s) => ({ ...s, ...(states[s.key] ?? { done: false, doneAt: null }) }));
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done) ?? null;
  return { steps, done, total: steps.length, next, complete: next === null };
}

// ─── E-mails d'accompagnement de l'essai ───────────────────────────────────

export type MailKey = "j1" | "j3" | "j7" | "j12";
export const MAIL_DAYS: Record<MailKey, number> = { j1: 1, j3: 3, j7: 7, j12: 12 };
const MAIL_ORDER: MailKey[] = ["j1", "j3", "j7", "j12"];

/** Jour de l'essai : 1 le jour de la validation, TRIAL_DAYS + 1 le dernier jour d'accès. */
export function trialDay(trialEndsOn: string, today: string): number {
  const left = Math.round((Date.parse(trialEndsOn) - Date.parse(today)) / 86_400_000);
  return TRIAL_DAYS - left + 1;
}

/**
 * E-mail à envoyer aujourd'hui : le plus récent qui est dû et pas encore traité.
 * Les plus anciens non envoyés sont sautés (`skip`), pour ne jamais en envoyer deux d'un coup.
 */
export function dueMail(day: number, sent: Record<string, string>, opts: { subscribed: boolean }): { send: MailKey | null; skip: MailKey[] } {
  if (day < 1 || day > TRIAL_DAYS + 1) return { send: null, skip: [] };
  const due = MAIL_ORDER.filter((k) => MAIL_DAYS[k] <= day && !sent[k]);
  if (!due.length) return { send: null, skip: [] };
  const last = due[due.length - 1];
  const skip = due.slice(0, -1);
  // Déjà décidé à s'abonner : pas de rappel de fin d'essai.
  if (last === "j12" && opts.subscribed) return { send: null, skip: due };
  return { send: last, skip };
}
