import type { Trip, TripCost, Txn } from "../types";
import { addDays, daysBetween, inRange } from "../dates";
import { countsAsSpending, effectiveCategory, round2, spend } from "../money";
import { byCategory } from "./spending";

export type TripSummary = {
  trip: Trip;
  days: number;
  total: number;
  perDay: number;
  /** Spent while away (dated inside the trip). */
  duringTotal: number;
  /** Booked before/after but tagged to the trip (flights, hotels). */
  taggedTotal: number;
  /** Paid outside your banks (added by hand). */
  costsTotal: number;
  costs: TripCost[];
  categories: { category: string; total: number; count: number }[];
  txns: Txn[];
  before: { start: string; end: string; total: number; perDay: number };
  after: { start: string; end: string; total: number; perDay: number; days: number; complete: boolean };
  /** Travel-looking charges in the month before the trip that are not tagged yet. */
  suggestions: Txn[];
};

const WINDOW = 14;

export function tripSummary(trip: Trip, txns: Txn[], today: string, costs: TripCost[] = []): TripSummary {
  const days = daysBetween(trip.startDate, trip.endDate) + 1;
  const spendable = txns.filter(countsAsSpending);

  const tripTxns = spendable.filter((t) => t.tripId === trip.id || (t.tripId === null && inRange(t.date, trip.startDate, trip.endDate)));
  const during = tripTxns.filter((t) => inRange(t.date, trip.startDate, trip.endDate));
  const tagged = tripTxns.filter((t) => !inRange(t.date, trip.startDate, trip.endDate));

  const notTrip = spendable.filter((t) => t.tripId !== trip.id);
  const bStart = addDays(trip.startDate, -WINDOW);
  const bEnd = addDays(trip.startDate, -1);
  const aStart = addDays(trip.endDate, 1);
  const aEndFull = addDays(trip.endDate, WINDOW);
  const aEnd = aEndFull < today ? aEndFull : addDays(today, -1);
  const afterDays = Math.max(0, daysBetween(aStart, aEnd) + 1);

  const beforeTotal = spend(notTrip.filter((t) => inRange(t.date, bStart, bEnd)));
  const afterTotal = afterDays > 0 ? spend(notTrip.filter((t) => inRange(t.date, aStart, aEnd))) : 0;

  const suggestions = spendable.filter(
    (t) =>
      t.tripId === null &&
      t.amount > 0 &&
      !t.refunded &&
      inRange(t.date, addDays(trip.startDate, -60), bEnd) &&
      (effectiveCategory(t) === "TRAVEL" || /airline|airlines|frontier|united|delta|southwest|spirit|jetblue|american air|airbnb|hotel|expedia|booking\.com|cheapoair/i.test(`${t.merchant ?? ""} ${t.name}`)),
  );

  const costsTotal = round2(costs.reduce((s, c) => s + c.amount, 0));
  const total = round2(spend(tripTxns) + costsTotal);
  const categories = byCategory(tripTxns);
  if (costsTotal > 0) {
    const travel = categories.find((c) => c.category === "TRAVEL");
    if (travel) {
      travel.total = round2(travel.total + costsTotal);
      travel.count += costs.length;
    } else categories.push({ category: "TRAVEL", total: costsTotal, count: costs.length });
    categories.sort((a, b) => b.total - a.total);
  }
  return {
    trip,
    days,
    total,
    perDay: round2(total / days),
    duringTotal: spend(during),
    taggedTotal: spend(tagged),
    costsTotal,
    costs,
    categories,
    txns: [...tripTxns].sort((a, b) => a.date.localeCompare(b.date)),
    before: { start: bStart, end: bEnd, total: beforeTotal, perDay: round2(beforeTotal / WINDOW) },
    after: {
      start: aStart,
      end: aEnd,
      total: afterTotal,
      perDay: afterDays ? round2(afterTotal / afterDays) : 0,
      days: afterDays,
      complete: aEnd === aEndFull,
    },
    suggestions,
  };
}

export type DetectedTrip = { startDate: string; endDate: string; regions: string[]; count: number; total: number };

/** Find runs of in-person spending outside your home state (e.g. a week of Florida charges). */
export function detectTrips(txns: Txn[], homeRegion: string): DetectedTrip[] {
  const away = txns
    .filter((t) => countsAsSpending(t) && t.region && t.region.toUpperCase() !== homeRegion.toUpperCase() && t.channel !== "online")
    .sort((a, b) => a.date.localeCompare(b.date));

  const trips: DetectedTrip[] = [];
  let cur: Txn[] = [];
  const flush = () => {
    if (!cur.length) return;
    const startDate = cur[0].date;
    const endDate = cur[cur.length - 1].date;
    if (cur.length >= 3 || daysBetween(startDate, endDate) >= 1) {
      trips.push({
        startDate,
        endDate,
        regions: [...new Set(cur.map((t) => t.region!.toUpperCase()))],
        count: cur.length,
        total: spend(cur),
      });
    }
    cur = [];
  };
  for (const t of away) {
    if (cur.length && daysBetween(cur[cur.length - 1].date, t.date) > 2) flush();
    cur.push(t);
  }
  flush();
  return trips.reverse();
}
