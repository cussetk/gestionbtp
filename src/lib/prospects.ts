/**
 * Prospection de ClimTerrain : étapes du pipeline, priorités, échéances de relance, numéros
 * WhatsApp et modèles de messages. Règles pures.
 */
import { addDays } from "./dates";

export const PROSPECT_STAGES = [
  { key: "nouveau", label: "À contacter", tone: "slate" },
  { key: "contacte", label: "Premier contact", tone: "sky" },
  { key: "demo", label: "Démo faite", tone: "violet" },
  { key: "essai", label: "Essai en cours", tone: "brand" },
  { key: "negociation", label: "Négociation", tone: "amber" },
  { key: "signe", label: "Client signé", tone: "emerald" },
  { key: "perdu", label: "Perdu", tone: "red" },
] as const;
export type ProspectStage = (typeof PROSPECT_STAGES)[number]["key"];

export const ACTIVE_STAGES = PROSPECT_STAGES.filter((s) => s.key !== "perdu" && s.key !== "signe").map((s) => s.key) as ProspectStage[];

export function stageLabel(k: string): string {
  return PROSPECT_STAGES.find((s) => s.key === k)?.label ?? k;
}

export function nextStage(k: string): ProspectStage | null {
  const i = PROSPECT_STAGES.findIndex((s) => s.key === k);
  return i >= 0 && i < PROSPECT_STAGES.length - 2 ? PROSPECT_STAGES[i + 1].key : null;
}

export function prevStage(k: string): ProspectStage | null {
  const i = PROSPECT_STAGES.findIndex((s) => s.key === k);
  return i > 0 && k !== "perdu" ? PROSPECT_STAGES[i - 1].key : null;
}

export const PRIORITIES = { haute: "Haute", moyenne: "Moyenne", basse: "Basse" } as const;

export const ACTIVITY_KINDS = {
  note: "Note",
  appel: "Appel",
  whatsapp: "WhatsApp",
  email: "E-mail",
  demo: "Démo",
  rdv: "Rendez-vous",
  etape: "Étape",
} as const;
export type ActivityKind = keyof typeof ACTIVITY_KINDS;

export type Due = "retard" | "aujourdhui" | "bientot" | "plus_tard" | "aucune";

export function dueOf(nextActionOn: string | null, today: string): Due {
  if (!nextActionOn) return "aucune";
  if (nextActionOn < today) return "retard";
  if (nextActionOn === today) return "aujourdhui";
  if (nextActionOn <= addDays(today, 7)) return "bientot";
  return "plus_tard";
}

/** Numéro au format WhatsApp (international, sans « + ») : Guadeloupe 0690 → 590690, métropole 06 → 336. */
export function whatsappNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let d = phone.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) return d.slice(1);
  if (d.startsWith("00")) return d.slice(2);
  if (/^0(690|691)\d{6}$/.test(d)) return `590${d.slice(1)}`; // Guadeloupe
  if (/^0(696|697)\d{6}$/.test(d)) return `596${d.slice(1)}`; // Martinique
  if (/^0(694)\d{6}$/.test(d)) return `594${d.slice(1)}`; // Guyane
  if (/^0(692|693)\d{6}$/.test(d)) return `262${d.slice(1)}`; // Réunion
  if (/^0[67]\d{8}$/.test(d)) return `33${d.slice(1)}`;
  if (/^0[1-59]\d{8}$/.test(d)) return `33${d.slice(1)}`;
  d = d.replace(/^0/, "");
  return d.length >= 9 ? d : null;
}

export type Template = { key: string; label: string; channel: "whatsapp" | "email"; subject?: string; body: string };

/** Modèles par défaut ; {contact}, {entreprise}, {commune}, {lien} sont remplacés. */
export const DEFAULT_TEMPLATES: Template[] = [
  {
    key: "premier_contact",
    label: "Premier contact",
    channel: "whatsapp",
    body: "Bonjour {contact}, je suis Kévin, de ClimTerrain. On a créé un logiciel pensé pour les climaticiens de Guadeloupe : devis signés sur le téléphone, fiches d'intervention, registre des fluides et CERFA en un clic. Je peux vous le montrer en 15 minutes cette semaine ?",
  },
  {
    key: "apres_appel",
    label: "Après un appel",
    channel: "whatsapp",
    body: "Merci pour l'échange {contact} ! Comme promis, voici le lien pour essayer ClimTerrain gratuitement pendant 14 jours : {lien}. Je reste disponible si vous avez la moindre question.",
  },
  {
    key: "apres_demo",
    label: "Après la démo",
    channel: "email",
    subject: "ClimTerrain pour {entreprise} : votre essai gratuit",
    body: "Bonjour {contact},\n\nMerci pour votre temps aujourd'hui. Pour démarrer votre essai gratuit de 14 jours : {lien}\n\nCe que vous pourrez tester dès la première semaine :\n- un devis signé par le client sur votre téléphone ;\n- une fiche d'intervention avec photos et registre des fluides ;\n- la relance automatique des devis.\n\nJe vous appelle dans quelques jours pour voir comment ça se passe.\n\nKévin\nClimTerrain",
  },
  {
    key: "fin_essai",
    label: "Fin d'essai",
    channel: "whatsapp",
    body: "Bonjour {contact}, votre essai ClimTerrain se termine bientôt. Qu'en pensez-vous ? Si c'est bon pour vous, je vous aide à choisir la formule adaptée à {entreprise}.",
  },
  {
    key: "relance",
    label: "Relance",
    channel: "whatsapp",
    body: "Bonjour {contact}, je me permets de revenir vers vous au sujet de ClimTerrain. Avez-vous eu le temps d'y réfléchir ? Je peux vous rappeler quand ça vous arrange.",
  },
];

export function fillTemplate(text: string, v: { contact?: string | null; entreprise: string; commune?: string | null; lien: string }): string {
  return text
    .replaceAll("{contact}", v.contact?.split(" ")[0] || "")
    .replaceAll("{entreprise}", v.entreprise)
    .replaceAll("{commune}", v.commune ?? "")
    .replaceAll("{lien}", v.lien)
    .replace(/Bonjour ,/g, "Bonjour,")
    .replace(/ {2,}/g, " ");
}

/** Colonnes reconnues à l'import (en-têtes en minuscules, sans accents). */
export const IMPORT_COLUMNS: Record<string, string[]> = {
  company: ["entreprise", "societe", "raison sociale", "nom", "company"],
  contactName: ["contact", "gerant", "dirigeant", "nom du contact", "interlocuteur"],
  phone: ["telephone", "tel", "portable", "mobile", "phone", "numero"],
  email: ["email", "e-mail", "mail", "courriel"],
  city: ["commune", "ville", "city", "localite"],
  trade: ["metier", "activite", "categorie", "secteur"],
  size: ["taille", "effectif", "salaries"],
  website: ["site", "site web", "website", "url"],
  siren: ["siren", "siret"],
  notes: ["notes", "remarques", "commentaire", "commentaires"],
};

function norm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Lecture d'un CSV (séparateur ; ou ,, guillemets) → lignes avec les colonnes reconnues. */
export function parseProspectCsv(text: string): { rows: Record<string, string>[]; mapped: Record<string, string>; unknown: string[] } {
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const records: string[][] = [];
  let field = "";
  let rec: string[] = [];
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      rec.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && clean[i + 1] === "\n") i++;
      rec.push(field);
      if (rec.some((x) => x.trim())) records.push(rec);
      rec = [];
      field = "";
    } else field += c;
  }
  rec.push(field);
  if (rec.some((x) => x.trim())) records.push(rec);
  const [header, ...body] = records;
  if (!header) return { rows: [], mapped: {}, unknown: [] };
  const mapped: Record<string, string> = {};
  const index: Record<string, number> = {};
  const unknown: string[] = [];
  header.forEach((h, i) => {
    const n = norm(h);
    const key = Object.entries(IMPORT_COLUMNS).find(([, names]) => names.includes(n))?.[0];
    if (key && index[key] === undefined) {
      index[key] = i;
      mapped[key] = h.trim();
    } else if (h.trim()) unknown.push(h.trim());
  });
  const rows = body
    .map((r) => Object.fromEntries(Object.entries(index).map(([k, i]) => [k, (r[i] ?? "").trim()])))
    .filter((r) => r.company);
  return { rows, mapped, unknown };
}
