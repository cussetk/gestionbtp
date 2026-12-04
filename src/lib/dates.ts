/** Formats de date en français, dans le fuseau de l'entreprise. */
export function formatDate(d: Date | string | null | undefined, timeZone = "Europe/Paris"): string {
  if (!d) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone }).format(new Date(d));
}

export function formatDateTime(d: Date | string | null | undefined, timeZone = "Europe/Paris"): string {
  if (!d) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(d));
}

/** Date du jour « AAAA-MM-JJ » dans le fuseau de l'entreprise. */
export function localDate(timeZone: string, at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** « AAAA-MM-JJ » + n jours. */
export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** « 2026-11-09 » → « 9 novembre 2026 ». */
export function formatIsoDate(isoDate: string | null | undefined, style: "long" | "medium" = "long"): string {
  if (!isoDate) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: style, timeZone: "UTC" }).format(new Date(`${isoDate}T12:00:00Z`));
}
