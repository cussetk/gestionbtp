/**
 * Trophées : paliers de chiffre d'affaires facturé avec ClimTerrain (par année civile) et
 * trophées de qualité. Privés : seul le patron les voit, et lui seul décide de les partager.
 */

export type TrophyTier = "bronze" | "argent" | "or" | "platine" | "diamant";

export type TrophyDef = {
  key: string;
  label: string;
  short: string;
  hint: string;
  tier: TrophyTier;
  /** Palier de chiffre d'affaires HT (centimes), pour les trophées annuels. */
  amountCents?: number;
  kind: "ca" | "qualite";
};

export const CA_TROPHIES: TrophyDef[] = [
  { key: "ca_10k", label: "10 000 € facturés", short: "10 k€", hint: "dans l'année avec ClimTerrain", tier: "bronze", amountCents: 1_000_000, kind: "ca" },
  { key: "ca_25k", label: "25 000 € facturés", short: "25 k€", hint: "dans l'année avec ClimTerrain", tier: "bronze", amountCents: 2_500_000, kind: "ca" },
  { key: "ca_50k", label: "50 000 € facturés", short: "50 k€", hint: "dans l'année avec ClimTerrain", tier: "argent", amountCents: 5_000_000, kind: "ca" },
  { key: "ca_100k", label: "100 000 € facturés", short: "100 k€", hint: "dans l'année avec ClimTerrain", tier: "or", amountCents: 10_000_000, kind: "ca" },
  { key: "ca_250k", label: "250 000 € facturés", short: "250 k€", hint: "dans l'année avec ClimTerrain", tier: "or", amountCents: 25_000_000, kind: "ca" },
  { key: "ca_500k", label: "500 000 € facturés", short: "500 k€", hint: "dans l'année avec ClimTerrain", tier: "platine", amountCents: 50_000_000, kind: "ca" },
  { key: "ca_1m", label: "1 000 000 € facturés", short: "1 M€", hint: "dans l'année avec ClimTerrain", tier: "diamant", amountCents: 100_000_000, kind: "ca" },
];

export const QUALITY_TROPHIES: TrophyDef[] = [
  { key: "devis_en_ligne", label: "Premier devis signé en ligne", short: "Signé en ligne", hint: "Le client a signé depuis son téléphone", tier: "bronze", kind: "qualite" },
  { key: "interventions_100", label: "100 interventions réalisées", short: "100 interv.", hint: "Terminées dans ClimTerrain", tier: "argent", kind: "qualite" },
  { key: "contrats_20", label: "20 contrats d'entretien actifs", short: "20 contrats", hint: "Du chiffre d'affaires qui revient chaque année", tier: "or", kind: "qualite" },
  { key: "trimestre_sans_retard", label: "Un trimestre sans facture en retard", short: "Zéro retard", hint: "Toutes les factures du trimestre payées à l'échéance", tier: "argent", kind: "qualite" },
  { key: "un_an", label: "Un an avec ClimTerrain", short: "1 an", hint: "Merci de votre confiance", tier: "bronze", kind: "qualite" },
];

export const ALL_TROPHIES = [...CA_TROPHIES, ...QUALITY_TROPHIES];

export function trophyDef(key: string): TrophyDef | undefined {
  return ALL_TROPHIES.find((t) => t.key === key);
}

export const TIER_COLORS: Record<TrophyTier, { from: string; to: string; ink: string; label: string }> = {
  bronze: { from: "#c98a54", to: "#8a5527", ink: "#4a2a10", label: "Bronze" },
  argent: { from: "#d7dde4", to: "#8b97a5", ink: "#2b3440", label: "Argent" },
  or: { from: "#f3d27a", to: "#b8892a", ink: "#4d3608", label: "Or" },
  platine: { from: "#cfe9ef", to: "#6fa6b5", ink: "#123c47", label: "Platine" },
  diamant: { from: "#bfe3ff", to: "#4c7fd6", ink: "#0d2350", label: "Diamant" },
};

/** Palier atteint et suivant, pour la barre de progression. */
export function caProgress(revenueCents: number): { reached: TrophyDef | null; next: TrophyDef | null; ratio: number } {
  const reached = [...CA_TROPHIES].reverse().find((t) => revenueCents >= t.amountCents!) ?? null;
  const next = CA_TROPHIES.find((t) => revenueCents < t.amountCents!) ?? null;
  const from = reached?.amountCents ?? 0;
  const ratio = next ? Math.max(0, Math.min(1, (revenueCents - from) / (next.amountCents! - from))) : 1;
  return { reached, next, ratio };
}

/** Année stockée d'un trophée trimestriel : 20263 = 3e trimestre 2026. */
export function quarterLabel(year: number): string {
  return year > 9999 ? `${["1er", "2e", "3e", "4e"][(year % 10) - 1]} trimestre ${Math.floor(year / 10)}` : String(year);
}
