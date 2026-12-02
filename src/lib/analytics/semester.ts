import type { Trip, TripCost, Txn } from "../types";
import { displayName, effectiveCategory, round2 } from "../money";
import type { Entry } from "./housing";
import { nice } from "./nextMove";

/** Your note if you wrote one ("Flight to Orlando"), otherwise the merchant without bank reference numbers. */
export function itemName(x: Pick<Txn, "merchant" | "name" | "note">) {
  if (x.note?.trim()) return x.note.trim();
  const cleaned = displayName(x)
    .replace(/\b(PPD|WEB|CCD|TEL|CO)\s*ID:?\s*\S+/gi, "")
    .replace(/\bID:?\s*\d{4,}/gi, "")
    .replace(/\d{6,}/g, "")
    .replace(/\s{2,}/g, " ")
    // Banks cut long names short ("PURDUE UNIVERSIT PAYROLL").
    .replace(/\bUNIVERSIT\b/gi, "University")
    .trim();
  return nice(cleaned || displayName(x));
}

/**
 * The Semester tab: plain totals for one term. What came in, what went to the university,
 * and what travel cost. Rent lives in housing.ts and is cut to the same months.
 */

export type Term = { key: string; label: string; start: string; end: string };

/** Fall is Aug–Dec, Spring Jan–May, Summer Jun–Jul: rent and tuition for a term land inside it. */
export function termOf(date: string): Term {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  if (m >= 8) return { key: `${y}-fall`, label: `Fall ${y}`, start: `${y}-08-01`, end: `${y}-12-31` };
  if (m <= 5) return { key: `${y}-spring`, label: `Spring ${y}`, start: `${y}-01-01`, end: `${y}-05-31` };
  return { key: `${y}-summer`, label: `Summer ${y}`, start: `${y}-06-01`, end: `${y}-07-31` };
}

/** This term and the ones before it, newest first. */
export function recentTerms(today: string, n = 3): Term[] {
  const out: Term[] = [termOf(today)];
  while (out.length < n) {
    const prev = new Date(`${out[out.length - 1].start}T12:00:00Z`);
    prev.setUTCDate(0); // last day of the month before
    out.push(termOf(prev.toISOString().slice(0, 10)));
  }
  return out;
}

export type Line = { name: string; total: number; count: number; items: Item[] };
export type Item = { key: string; date: string; name: string; amount: number; typedIn?: Entry };

function group(items: Item[]): Line[] {
  const by = new Map<string, Line>();
  for (const i of items) {
    const k = i.name.toLowerCase();
    const l = by.get(k) ?? { name: i.name, total: 0, count: 0, items: [] };
    l.total = round2(l.total + i.amount);
    l.count += 1;
    l.items.push(i);
    by.set(k, l);
  }
  for (const l of by.values()) l.items.sort((a, b) => b.date.localeCompare(a.date));
  return [...by.values()].filter((l) => Math.abs(l.total) >= 0.01).sort((a, b) => b.total - a.total);
}

const inTerm = (d: string, t: Term) => d >= t.start && d <= t.end;
const sum = (items: { amount: number }[]) => round2(items.reduce((s, i) => s + i.amount, 0));
const typed = (entries: Entry[], kind: string, t: Term, sign = 1): Item[] =>
  entries.filter((e) => e.kind === kind && inTerm(e.date, t)).map((e) => ({ key: `e${e.id}`, date: e.date, name: e.name, amount: sign * e.amount, typedIn: e }));

/** Pay and other income, not your own transfers or friends paying you back. */
export function earned(txns: Txn[], entries: Entry[], t: Term) {
  const items: Item[] = [
    ...txns
      .filter((x) => !x.internal && !x.excluded && inTerm(x.date, t) && effectiveCategory(x) === "INCOME" && x.amount < 0)
      .map((x) => ({ key: x.id, date: x.date, name: itemName(x), amount: -x.amount })),
    ...typed(entries, "earned", t),
  ];
  return { total: sum(items), lines: group(items), items };
}

/** Your school's short name (SCHOOL_NAME, e.g. "State U"), used for labels and to find its charges. */
export function schoolName(env = process.env.SCHOOL_NAME) {
  return env?.trim() || "school";
}

function schoolMatcher(name: string) {
  const words = [name, "bursar", "tuition"].filter((w) => w && w !== "school").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`\\b(${words.join("|")})\\b`, "i");
  // Go by the merchant when the bank names one, so a cafe with the school in its address line doesn't count;
  // a merchant like "University Dining Services" still counts when the school is in the raw line.
  return (x: Pick<Txn, "merchant" | "name">) =>
    x.merchant ? re.test(x.merchant) || (/\b(universit|college|campus)/i.test(x.merchant) && re.test(x.name)) : re.test(x.name);
}

/** Everything paid to the university: tuition, fees, dining, parking. Refunds from it count against. */
export function paidToSchool(txns: Txn[], entries: Entry[], t: Term, school = schoolName()) {
  const isSchool = schoolMatcher(school);
  const items: Item[] = [
    ...txns
      .filter(
        (x) =>
          !x.internal &&
          !x.excluded &&
          inTerm(x.date, t) &&
          effectiveCategory(x) !== "INCOME" &&
          (isSchool(x) || x.categoryDetailed === "GENERAL_SERVICES_EDUCATION"),
      )
      .map((x) => ({ key: x.id, date: x.date, name: itemName(x), amount: x.amount })),
    ...typed(entries, "school", t),
  ];
  return { total: sum(items), lines: group(items), items };
}

/** Flights, hotels, rides and transit, plus trip costs paid another way. */
export function travel(txns: Txn[], entries: Entry[], t: Term, tripCosts: TripCost[] = [], trips: Trip[] = []) {
  const pick = (cat: string) =>
    txns
      .filter((x) => !x.internal && !x.excluded && inTerm(x.date, t) && effectiveCategory(x) === cat)
      .map((x) => ({ key: x.id, date: x.date, name: itemName(x), amount: x.amount }));
  const flights = pick("TRAVEL");
  const rides = pick("TRANSPORTATION");
  const elsewhere: Item[] = [
    ...tripCosts
      .filter((c) => inTerm(c.date, t))
      .map((c) => ({ key: `c${c.id}`, date: c.date, name: `${c.name} (${trips.find((tr) => tr.id === c.tripId)?.name ?? "trip"})`, amount: c.amount })),
    ...typed(entries, "travel", t),
  ];
  const items = [...flights, ...rides, ...elsewhere];
  return {
    total: sum(items),
    flights: { total: sum(flights), lines: group(flights) },
    rides: { total: sum(rides), lines: group(rides) },
    elsewhere: { total: sum(elsewhere), items: elsewhere },
  };
}
