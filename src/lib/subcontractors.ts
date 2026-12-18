/**
 * Obligation de vigilance envers un sous-traitant (code du travail, art. L8222-1 et D8222-5) :
 * dès 5 000 € HT, attestation URSSAF à la signature puis tous les 6 mois. On signale aussi
 * l'assurance (décennale, RC pro) arrivée à échéance.
 */
import { addMonths } from "./fluids";

export type ComplianceAlert = { level: "warn" | "danger"; text: string };

export function subcontractorAlerts(p: { vigilanceOn: string | null; insuranceUntil: string | null }, today: string): ComplianceAlert[] {
  const alerts: ComplianceAlert[] = [];
  if (!p.vigilanceOn) alerts.push({ level: "warn", text: "Attestation de vigilance URSSAF à demander" });
  else {
    const expires = addMonths(p.vigilanceOn, 6);
    if (expires < today) alerts.push({ level: "danger", text: "Attestation de vigilance URSSAF de plus de 6 mois : à renouveler" });
    else if (expires <= addMonths(today, 1)) alerts.push({ level: "warn", text: `Attestation de vigilance à renouveler avant le ${expires.split("-").reverse().join("/")}` });
  }
  if (!p.insuranceUntil) alerts.push({ level: "warn", text: "Attestation d'assurance (décennale, RC pro) à demander" });
  else if (p.insuranceUntil < today) alerts.push({ level: "danger", text: "Attestation d'assurance expirée" });
  return alerts;
}
