/** Date helpers that work on YYYY-MM-DD strings, so there are no timezone surprises. */

export function todayIn(timeZone = process.env.TZ_NAME || "America/Indiana/Indianapolis", now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function toUTC(d: string) {
  const [y, m, day] = d.split("-").map(Number);
  return Date.UTC(y, m - 1, day);
}

function fromUTC(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(d: string, n: number): string {
  return fromUTC(toUTC(d) + n * 86_400_000);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((toUTC(b) - toUTC(a)) / 86_400_000);
}

export function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return fromUTC(target.getTime());
}

export function startOfMonth(d: string): string {
  return d.slice(0, 8) + "01";
}

export function daysInMonth(d: string): number {
  const [y, m] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function dayOfMonth(d: string): number {
  return Number(d.slice(8, 10));
}

export function monthLabel(d: string): string {
  const [y, m] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", { month: "short", timeZone: "UTC" });
}

export function prettyDate(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function inRange(d: string, start: string, end: string): boolean {
  return d >= start && d <= end;
}

/** "Nov 24–26", or "Nov 28–Dec 2" across months. */
export function dateRange(a: string, b: string): string {
  if (a === b) return prettyDate(a);
  if (a.slice(0, 7) === b.slice(0, 7)) return `${prettyDate(a)}–${Number(b.slice(8, 10))}`;
  return `${prettyDate(a)}–${prettyDate(b)}`;
}

/** Monday of the week containing d. */
export function startOfWeek(d: string): string {
  const dow = new Date(`${d}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(d, -((dow + 6) % 7));
}

/** Hour of the day (0-23) in the app's time zone. */
export function hourIn(timeZone = process.env.TZ_NAME || "America/Indiana/Indianapolis", now = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(now));
}
