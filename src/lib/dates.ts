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

// ─── Heures dans le fuseau de l'entreprise (planning) ─────────────────────

function tzOffsetMs(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const v = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute"), v("second"));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** « 2026-12-07T08:30 » à l'heure de l'entreprise → instant UTC. */
export function zonedToUtc(local: string, timeZone: string): Date {
  const [d, t = "00:00"] = local.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const [h, mi] = t.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, day, h, mi);
  let utc = guess - tzOffsetMs(new Date(guess), timeZone);
  const again = guess - tzOffsetMs(new Date(utc), timeZone);
  if (again !== utc) utc = again;
  return new Date(utc);
}

/** Instant → « 2026-12-07T08:30 » à l'heure de l'entreprise (champ datetime-local). */
export function utcToLocalInput(at: Date, timeZone: string): string {
  const shifted = new Date(at.getTime() + tzOffsetMs(at, timeZone));
  return shifted.toISOString().slice(0, 16);
}

/** « 08:30 » à l'heure de l'entreprise. */
export function formatTime(at: Date | string, timeZone: string): string {
  return new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(at));
}

/** Lundi de la semaine d'une date « AAAA-MM-JJ ». */
export function weekStart(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  return addDays(isoDate, -dow);
}

/** « lun. 7 déc. » */
export function formatDayShort(isoDate: string): string {
  return new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${isoDate}T12:00:00Z`));
}

/** « lundi 7 décembre » */
export function formatDayLong(isoDate: string): string {
  return new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${isoDate}T12:00:00Z`));
}
