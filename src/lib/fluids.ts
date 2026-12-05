/**
 * Fluides frigorigènes : PRG, équivalent CO2 et périodicité des contrôles d'étanchéité.
 * Partagé serveur / navigateur (calcul en direct dans les formulaires).
 *
 * Règles (règlement (UE) 2024/573, art. 5 ; Code de l'environnement pour les HCFC) :
 *  - HFC et mélanges contenant des HFC (annexe I) : selon les tonnes équivalent CO2
 *      5 à < 50 t : 12 mois (24 avec détection permanente)
 *      50 à < 500 t : 6 mois (12)
 *      ≥ 500 t : 3 mois (6) — détection permanente obligatoire
 *      Hermétiquement scellé et étiqueté < 10 t : pas de contrôle périodique.
 *  - HFO purs (annexe II, section 1) : selon la charge en kg
 *      1 à < 10 kg : 12 mois (24) ; 10 à < 100 kg : 6 mois (12) ; ≥ 100 kg : 3 mois (6)
 *      Hermétiquement scellé < 2 kg : pas de contrôle périodique.
 *  - HCFC (R22) : contrôle dès 2 kg (2 à < 30 kg : 12 mois ; 30 à < 300 kg : 6 mois ; ≥ 300 kg : 3 mois).
 *  - Fluides naturels (R290, R600a, R744) : hors règlement F-gas, pas de contrôle périodique imposé.
 *  - Après réparation d'une fuite : nouveau contrôle dans le mois.
 *
 * PRG : valeurs de l'annexe I du règlement 2024/573 (HFC : AR4 ; HFO : AR6). Les mélanges sont
 * calculés par moyenne pondérée de leurs composants.
 */

export type FluidCategory = "hfc" | "hfo" | "hcfc" | "naturel";

export type Fluid = { code: string; label: string; category: FluidCategory; gwp: number; composition?: string };

/** PRG des composants (annexe I / annexe II du règlement 2024/573). */
const COMPONENT_GWP = {
  R32: 675,
  R125: 3500,
  R134a: 1430,
  R143a: 4470,
  R1234yf: 0.501,
  R1234ze: 1.37,
} as const;

function blend(parts: [keyof typeof COMPONENT_GWP, number][]): number {
  const v = parts.reduce((s, [c, pct]) => s + (COMPONENT_GWP[c] * pct) / 100, 0);
  return Math.round(v * 10) / 10;
}

export const FLUIDS: Fluid[] = [
  { code: "R32", label: "R32", category: "hfc", gwp: COMPONENT_GWP.R32 },
  { code: "R410A", label: "R410A", category: "hfc", gwp: blend([["R32", 50], ["R125", 50]]), composition: "R32 50 %, R125 50 %" },
  { code: "R134a", label: "R134a", category: "hfc", gwp: COMPONENT_GWP.R134a },
  { code: "R407C", label: "R407C", category: "hfc", gwp: blend([["R32", 23], ["R125", 25], ["R134a", 52]]), composition: "R32 23 %, R125 25 %, R134a 52 %" },
  { code: "R404A", label: "R404A", category: "hfc", gwp: blend([["R125", 44], ["R143a", 52], ["R134a", 4]]), composition: "R125 44 %, R143a 52 %, R134a 4 %" },
  { code: "R454B", label: "R454B", category: "hfc", gwp: blend([["R32", 68.9], ["R1234yf", 31.1]]), composition: "R32 68,9 %, R1234yf 31,1 %" },
  { code: "R454C", label: "R454C", category: "hfc", gwp: blend([["R32", 21.5], ["R1234yf", 78.5]]), composition: "R32 21,5 %, R1234yf 78,5 %" },
  { code: "R513A", label: "R513A", category: "hfc", gwp: blend([["R134a", 44], ["R1234yf", 56]]), composition: "R134a 44 %, R1234yf 56 %" },
  { code: "R449A", label: "R449A", category: "hfc", gwp: blend([["R32", 24.3], ["R125", 24.7], ["R1234yf", 25.3], ["R134a", 25.7]]), composition: "R32 24,3 %, R125 24,7 %, R1234yf 25,3 %, R134a 25,7 %" },
  { code: "R448A", label: "R448A", category: "hfc", gwp: blend([["R32", 26], ["R125", 26], ["R1234yf", 20], ["R1234ze", 7], ["R134a", 21]]), composition: "R32 26 %, R125 26 %, R1234yf 20 %, R1234ze 7 %, R134a 21 %" },
  { code: "R452A", label: "R452A", category: "hfc", gwp: blend([["R32", 11], ["R125", 59], ["R1234yf", 30]]), composition: "R32 11 %, R125 59 %, R1234yf 30 %" },
  { code: "R1234yf", label: "R1234yf (HFO)", category: "hfo", gwp: COMPONENT_GWP.R1234yf },
  { code: "R1234ze", label: "R1234ze(E) (HFO)", category: "hfo", gwp: COMPONENT_GWP.R1234ze },
  { code: "R22", label: "R22 (HCFC)", category: "hcfc", gwp: 1810 },
  { code: "R290", label: "R290 (propane)", category: "naturel", gwp: 0.02 },
  { code: "R600a", label: "R600a (isobutane)", category: "naturel", gwp: 0 },
  { code: "R744", label: "R744 (CO2)", category: "naturel", gwp: 1 },
];

const BY_CODE = new Map(FLUIDS.map((f) => [f.code.toLowerCase(), f]));

export function findFluid(code: string | null | undefined): Fluid | null {
  if (!code) return null;
  return BY_CODE.get(code.trim().toLowerCase().replace(/^r-/, "r")) ?? null;
}

export function fluidLabel(code: string | null | undefined): string {
  if (!code) return "—";
  return findFluid(code)?.label ?? code;
}

/** « 1 250 g » → « 1,25 kg ». */
export function formatKg(grams: number | null | undefined): string {
  if (grams == null) return "—";
  return `${(grams / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 3 })} kg`;
}

/** Saisie « 1,25 » (kg) → 1250 g ; vide → null ; illisible → NaN. */
export function parseKg(raw: string | null | undefined): number | null {
  const v = (raw ?? "").trim().replace(/\s/g, "").replace(",", ".").replace(/kg$/i, "");
  if (!v) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100_000) return Number.NaN;
  return Math.round(n * 1000);
}

export function gramsToInput(grams: number | null | undefined): string {
  if (grams == null) return "";
  return (grams / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 3, useGrouping: false });
}

export type LeakRule = {
  fluid: Fluid | null;
  category: FluidCategory | null;
  gwp: number | null;
  /** Tonnes équivalent CO2 (null si non calculable). */
  tco2e: number | null;
  /** Périodicité en mois ; null = pas de contrôle périodique imposé. */
  months: number | null;
  detectionRequired: boolean;
  /** Explication courte, affichée à l'utilisateur. */
  reason: string;
};

function tier(value: number, steps: [number, number, number], base: [number, number, number]): number | null {
  if (value >= steps[2]) return base[2];
  if (value >= steps[1]) return base[1];
  if (value >= steps[0]) return base[0];
  return null;
}

export function leakRule(input: {
  refrigerant: string | null | undefined;
  chargeGrams: number | null | undefined;
  customGwp?: number | null;
  hermeticallySealed?: boolean;
  leakDetection?: boolean;
}): LeakRule {
  const fluid = findFluid(input.refrigerant);
  const kg = input.chargeGrams != null ? input.chargeGrams / 1000 : null;
  const custom = !fluid && input.refrigerant && input.customGwp != null ? input.customGwp : null;
  const category: FluidCategory | null = fluid?.category ?? (custom != null ? "hfc" : null);
  const gwp = fluid?.gwp ?? custom;
  const tco2e = kg != null && gwp != null ? Math.round(kg * gwp) / 1000 : null;
  const detect = !!input.leakDetection;
  const out = (months: number | null, reason: string, detectionRequired = false): LeakRule => ({
    fluid,
    category,
    gwp,
    tco2e,
    months: months != null && detect ? months * 2 : months,
    detectionRequired,
    reason,
  });

  if (!input.refrigerant || kg == null) return out(null, "Fluide ou charge non renseignés : périodicité inconnue.");
  if (!category) return out(null, "Fluide inconnu : indiquez son PRG pour calculer l'équivalent CO2.");
  if (category === "naturel") return out(null, "Fluide naturel : pas de contrôle périodique imposé par le règlement F-gas.");
  if (category === "hcfc") {
    const m = tier(kg, [2, 30, 300], [12, 6, 3]);
    return m ? { ...out(m, "HCFC : contrôle dès 2 kg de charge."), months: m } : out(null, "HCFC de moins de 2 kg : pas de contrôle périodique.");
  }
  if (category === "hfo") {
    if (input.hermeticallySealed && kg < 2) return out(null, "Hermétiquement scellé, moins de 2 kg de HFO : pas de contrôle périodique.");
    const m = tier(kg, [1, 10, 100], [12, 6, 3]);
    if (!m) return out(null, "Moins de 1 kg de HFO : pas de contrôle périodique.");
    return out(m, `${kg.toLocaleString("fr-FR")} kg de HFO.`, kg >= 100);
  }
  const t = tco2e!;
  const tLabel = `${t.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} t éq. CO2`;
  if (input.hermeticallySealed && t < 10) return out(null, `${tLabel}, hermétiquement scellé (moins de 10 t) : pas de contrôle périodique.`);
  const m = tier(t, [5, 50, 500], [12, 6, 3]);
  if (!m) return out(null, `${tLabel} (moins de 5 t) : pas de contrôle périodique.`);
  return out(m, `${tLabel}.`, t >= 500);
}

export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

/**
 * Prochain contrôle d'étanchéité après un contrôle fait le `checkedOn`.
 * Fuite réparée : contrôle de suivi dans le mois. Fuite non réparée : à traiter tout de suite.
 */
export function nextLeakCheck(checkedOn: string, months: number | null, leak: { found: boolean; repaired: boolean }): string | null {
  if (leak.found && !leak.repaired) return checkedOn;
  const regular = months ? addMonths(checkedOn, months) : null;
  if (leak.found && leak.repaired) {
    const followUp = addMonths(checkedOn, 1);
    return regular && regular < followUp ? regular : followUp;
  }
  return regular;
}

/** État d'échéance pour l'affichage. */
export function leakDueState(nextOn: string | null, today: string, leakOpen = false): "fuite" | "retard" | "bientot" | "ok" | "aucun" {
  if (leakOpen) return "fuite";
  if (!nextOn) return "aucun";
  if (nextOn < today) return "retard";
  if (nextOn <= addMonths(today, 1)) return "bientot";
  return "ok";
}

// ─── Libellés ─────────────────────────────────────────────────────────────

export const EQUIPMENT_KINDS = [
  { key: "split_mural", label: "Split mural" },
  { key: "console", label: "Console" },
  { key: "cassette", label: "Cassette" },
  { key: "gainable", label: "Gainable" },
  { key: "groupe_exterieur", label: "Groupe extérieur" },
  { key: "pac_air_eau", label: "Pompe à chaleur air/eau" },
  { key: "vrv", label: "VRV / DRV" },
  { key: "chauffe_eau_thermo", label: "Chauffe-eau thermodynamique" },
  { key: "froid_commercial", label: "Froid commercial" },
  { key: "autre", label: "Autre" },
] as const;
export type EquipmentKind = (typeof EQUIPMENT_KINDS)[number]["key"];

export function equipmentKindLabel(k: string): string {
  return EQUIPMENT_KINDS.find((x) => x.key === k)?.label ?? k;
}

export const INTERVENTION_TYPES = [
  { key: "installation", label: "Installation" },
  { key: "mise_en_service", label: "Mise en service" },
  { key: "entretien", label: "Entretien" },
  { key: "depannage", label: "Dépannage" },
  { key: "controle_etancheite", label: "Contrôle d'étanchéité" },
  { key: "demontage", label: "Démontage" },
  { key: "visite", label: "Visite technique" },
  { key: "autre", label: "Autre" },
] as const;
export type InterventionType = (typeof INTERVENTION_TYPES)[number]["key"];

export function interventionTypeLabel(k: string): string {
  return INTERVENTION_TYPES.find((x) => x.key === k)?.label ?? k;
}

export const INTERVENTION_STATUS_LABELS: Record<string, string> = {
  planifiee: "Planifiée",
  en_cours: "En cours",
  terminee: "Terminée",
  annulee: "Annulée",
};

/** Cases « nature de l'intervention » de la fiche CERFA 15497*04. */
export const FLUID_NATURES = [
  { key: "assemblage", label: "Assemblage de l'équipement" },
  { key: "mise_en_service", label: "Mise en service de l'équipement" },
  { key: "modification", label: "Modification de l'équipement" },
  { key: "maintenance", label: "Maintenance de l'équipement" },
  { key: "controle_periodique", label: "Contrôle d'étanchéité périodique" },
  { key: "controle_non_periodique", label: "Contrôle d'étanchéité non périodique" },
  { key: "demantelement", label: "Démantèlement" },
  { key: "autre", label: "Autre" },
] as const;
export type FluidNature = (typeof FLUID_NATURES)[number]["key"];

export function isLeakCheck(natures: readonly string[]): boolean {
  return natures.includes("controle_periodique") || natures.includes("controle_non_periodique") || natures.includes("mise_en_service");
}

/** Nature proposée par défaut selon le type d'intervention. */
export function defaultNatures(type: string): FluidNature[] {
  switch (type) {
    case "installation":
      return ["assemblage", "mise_en_service"];
    case "mise_en_service":
      return ["mise_en_service"];
    case "controle_etancheite":
      return ["controle_periodique"];
    case "demontage":
      return ["demantelement"];
    case "entretien":
    case "depannage":
      return ["maintenance"];
    default:
      return [];
  }
}

export const MOVE_LABELS: Record<string, string> = {
  achat: "Achat / réception",
  charge: "Charge dans un équipement",
  recuperation: "Récupération",
  retour: "Retour au distributeur",
  cession: "Cession",
  pesee: "Correction après pesée",
};

export const QUALITY_LABELS: Record<string, string> = { vierge: "Vierge", recycle: "Recyclé", regenere: "Régénéré", dechet: "Déchet / à traiter" };

/** Effet d'un mouvement sur le contenu d'une bouteille (grammes signés). */
export function cylinderEffect(kind: string, grams: number): number {
  switch (kind) {
    case "achat":
    case "recuperation":
      return grams;
    case "pesee":
      return grams;
    default:
      return -grams;
  }
}
