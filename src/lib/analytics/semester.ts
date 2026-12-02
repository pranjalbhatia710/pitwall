import type { Trip, TripCost, Txn } from "../types";
import { countsAsSpending, displayName, effectiveCategory, isSchoolCharge, round2, schoolName } from "../money";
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
    // Banks cut long names short ("STATE UNIVERSIT PAYROLL").
    .replace(/\bUNIVERSIT\b/gi, "University")
    .trim();
  return nice(cleaned || displayName(x));
}

/**
 * The Semester tab: plain totals for one term. What came in, what went to the university,
 * and what travel cost. Rent lives in housing.ts and is cut to the same months.
 */

/** A term's money window. note is what the school calendar says (e.g. "Classes Aug 24, finals end Dec 19"). */
export type Term = { key: string; label: string; start: string; end: string; note?: string };

/**
 * Your school's real terms, from SCHOOL_TERMS (JSON list of {key,label,start,end,note}). Each window should run
 * from the day after the previous one ends, so money spent just before a term (move-in, tuition) counts toward it.
 */
export function schoolTerms(env = process.env.SCHOOL_TERMS): Term[] | null {
  if (!env) return null;
  try {
    const list = (JSON.parse(env) as Term[]).filter((t) => t.key && t.label && t.start <= t.end);
    return list.length ? list.sort((a, b) => a.start.localeCompare(b.start)) : null;
  } catch {
    return null;
  }
}

/**
 * Without SCHOOL_TERMS, a typical US calendar: Fall Aug 1 – Dec 20, Winter break Dec 21 – Jan 10,
 * Spring Jan 11 – May 10, Summer May 11 – Jul 31.
 */
function defaultTermOf(date: string): Term {
  const y = Number(date.slice(0, 4));
  const md = date.slice(5);
  if (md >= "08-01" && md <= "12-20") return { key: `${y}-fall`, label: `Fall ${y}`, start: `${y}-08-01`, end: `${y}-12-20` };
  if (md >= "12-21") return { key: `${y}-winter`, label: `Winter break ${y}–${String(y + 1).slice(2)}`, start: `${y}-12-21`, end: `${y + 1}-01-10` };
  if (md <= "01-10") return { key: `${y - 1}-winter`, label: `Winter break ${y - 1}–${String(y).slice(2)}`, start: `${y - 1}-12-21`, end: `${y}-01-10` };
  if (md <= "05-10") return { key: `${y}-spring`, label: `Spring ${y}`, start: `${y}-01-11`, end: `${y}-05-10` };
  return { key: `${y}-summer`, label: `Summer ${y}`, start: `${y}-05-11`, end: `${y}-07-31` };
}

export function termOf(date: string, list = schoolTerms()): Term {
  return list?.find((t) => date >= t.start && date <= t.end) ?? defaultTermOf(date);
}

/** This term and the ones before it, newest first. */
export function recentTerms(today: string, n = 3, list = schoolTerms()): Term[] {
  const out: Term[] = [termOf(today, list)];
  while (out.length < n) {
    const before = new Date(`${out[out.length - 1].start}T12:00:00Z`);
    before.setUTCDate(before.getUTCDate() - 1);
    out.push(termOf(before.toISOString().slice(0, 10), list));
  }
  return out;
}

export type Line = { name: string; total: number; count: number; items: Item[] };
export type Item = { key: string; date: string; name: string; amount: number; typedIn?: Entry };

export function group(items: Item[]): Line[] {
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

/** A paycheck pays for work done before it: count it toward the term you worked (about 10 days before payday). */
const PAYCHECK_RE = /\b(payroll|salary|direct dep)/i;
const PAY_LAG_DAYS = 10;
const workedOn = (x: Pick<Txn, "date" | "merchant" | "name">) => {
  if (!PAYCHECK_RE.test(`${x.merchant ?? ""} ${x.name}`)) return x.date;
  const d = new Date(`${x.date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - PAY_LAG_DAYS);
  return d.toISOString().slice(0, 10);
};

/** Pay and other income (prizes, interest), not your own transfers or friends paying you back. */
export function earned(txns: Txn[], entries: Entry[], t: Term) {
  const items: Item[] = [
    ...txns
      .filter((x) => !x.internal && !x.excluded && inTerm(workedOn(x), t) && effectiveCategory(x) === "INCOME" && x.amount < 0)
      .map((x) => ({ key: x.id, date: x.date, name: itemName(x), amount: -x.amount })),
    ...typed(entries, "earned", t),
  ];
  return { total: sum(items), lines: group(items), items };
}

export { schoolName };

/** Everything paid to the university: tuition, fees, dining, parking. Refunds from it count against. */
export function paidToSchool(txns: Txn[], entries: Entry[], t: Term, school = schoolName()) {
  const isSchool = (x: Txn) => isSchoolCharge(x, school);
  const items: Item[] = [
    ...txns
      .filter(
        (x) =>
          !x.internal &&
          !x.excluded &&
          inTerm(x.date, t) &&
          effectiveCategory(x) !== "INCOME" &&
          isSchool(x),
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

const TRAVEL_CATS = new Set(["TRAVEL", "TRANSPORTATION"]);

/**
 * Everyday spending for the term: what counts as spending (so already not rent, tuition, transfers or pay),
 * minus anything paid to the school, minus travel. Travel is added back from travel() so the two totals agree.
 */
export function spentInTerm(txns: Txn[], t: Term, school = schoolName()) {
  const counted = txns.filter((x) => inTerm(x.date, t) && countsAsSpending(x) && !isSchoolCharge(x, school));
  const everyday = counted.filter((x) => !TRAVEL_CATS.has(effectiveCategory(x)));
  return { withoutTravel: sum(everyday) };
}
