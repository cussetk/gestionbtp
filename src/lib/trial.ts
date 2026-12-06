/**
 * Essai gratuit de 14 jours : il démarre quand le gestionnaire valide l'espace (pas à l'inscription),
 * et l'accès s'arrête après le dernier jour, dans le fuseau de l'entreprise. Les données sont gardées.
 */
import { addDays } from "@/lib/dates";

export const TRIAL_DAYS = 14;

/** Dernier jour d'accès pour un essai validé le jour `validatedOn` (AAAA-MM-JJ). */
export function trialEnd(validatedOn: string, days = TRIAL_DAYS): string {
  return addDays(validatedOn, days);
}

export type TrialState =
  | { kind: "none" }
  | { kind: "pending" }
  | { kind: "running"; endsOn: string; daysLeft: number }
  | { kind: "expired"; endsOn: string };

/** `daysLeft` : jours pleins après aujourd'hui (14 le jour de la validation, 0 le dernier jour). */
export function trialState(plan: string, trialEndsOn: string | null, today: string): TrialState {
  if (plan !== "essai") return { kind: "none" };
  if (!trialEndsOn) return { kind: "pending" };
  if (today > trialEndsOn) return { kind: "expired", endsOn: trialEndsOn };
  const daysLeft = Math.round((Date.parse(trialEndsOn) - Date.parse(today)) / 86_400_000);
  return { kind: "running", endsOn: trialEndsOn, daysLeft };
}
