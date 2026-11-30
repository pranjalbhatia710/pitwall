import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { requirePageSession } from "@/lib/auth";
import { getTrips } from "@/lib/queries";
import { getMarkedTxns } from "@/lib/overview";
import { addDays, inRange, prettyDate, todayIn } from "@/lib/dates";
import { CATEGORY_LABELS, countsAsSpending, displayName, effectiveCategory, label, round2, usd } from "@/lib/money";
import { buildReport, periodRange, type PeriodKey } from "@/lib/analytics/report";
import type { Txn } from "@/lib/types";
import { Avatar, CategoryBars, ChargeLine, Empty, NotCounted, PageTitle, PaceChart, Section } from "@/components/charts";
import { ReviewQueue } from "@/components/ReviewQueue";
import { SubmitButton } from "@/components/client";
import { ThisWeek } from "@/components/ThisWeek";
import { tagToTrip, updateTransaction } from "../actions";

type SP = Promise<{ p?: string; cat?: string; q?: string }>;

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<p className="text-sm text-ink-2">Loading…</p>}>
      <Spending searchParams={searchParams} />
    </Suspense>
  );
}

const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: "month", label: "This month" },
  { key: "last", label: "Last month" },
  { key: "90", label: "90 days" },
];

function dayLabel(d: string, today: string) {
  if (d === today) return "Today";
  if (d === addDays(today, -1)) return "Yesterday";
  const wd = new Date(`${d}T12:00:00Z`).toLocaleString("en-US", { weekday: "short", timeZone: "UTC" });
  return `${wd}, ${prettyDate(d)}`;
}

async function Spending({ searchParams }: { searchParams: SP }) {
  await connection();
  await requirePageSession();
  const raw = await searchParams;
  const one = (v: unknown) => (typeof v === "string" ? v : undefined);
  const sp = { p: one(raw.p), cat: one(raw.cat), q: one(raw.q) };
  const key: PeriodKey = sp.p === "last" || sp.p === "90" ? sp.p : "month";
  const today = todayIn();
  const range = periodRange(key, today);
  const q = (sp.q ?? "").toLowerCase().trim().slice(0, 80);
  // A search looks through everything synced (up to two years), not just this period.
  const [all, trips] = await Promise.all([getMarkedTxns(q ? addDays(today, -730) : addDays(range.prevStart, -95)), getTrips()]);
  const r = buildReport(all, range);

  const list = all.filter(
    (t) =>
      (q ? true : inRange(t.date, range.start, range.end)) &&
      (!q || `${t.name} ${t.merchant ?? ""} ${t.note ?? ""}`.toLowerCase().includes(q)) &&
      (!sp.cat || effectiveCategory(t) === sp.cat),
  );
  const byDay = new Map<string, Txn[]>();
  for (const t of list.slice(0, 400)) {
    if (!byDay.has(t.date)) byDay.set(t.date, []);
    byDay.get(t.date)!.push(t);
  }

  const href = (o: { p?: string; cat?: string | null; q?: string }) => {
    const params = new URLSearchParams();
    const p = o.p ?? key;
    if (p !== "month") params.set("p", p);
    const cat = o.cat === undefined ? sp.cat : o.cat;
    if (cat) params.set("cat", cat);
    if (o.q) params.set("q", o.q);
    return `/transactions${params.size ? `?${params}` : ""}`;
  };
  const diff = r.total - r.prevTotal;

  // Running totals, day by day, for this period and the one before (same day index).
  const cumulative = (from: string, to: string, stop: string) => {
    const out: number[] = [];
    let sum = 0;
    for (let d = from; d <= to && d <= stop; d = addDays(d, 1)) {
      sum += all.filter((t) => t.date === d && countsAsSpending(t)).reduce((a, t) => a + t.amount, 0);
      out.push(Math.max(0, round2(sum)));
    }
    return out;
  };
  const nowLine = cumulative(range.start, range.end, today);
  const beforeLine = cumulative(range.prevStart, range.prevEnd, range.prevEnd);
  const cameIn = -all
    .filter((t) => !t.internal && !t.excluded && effectiveCategory(t) === "INCOME" && t.amount < 0 && inRange(t.date, range.start, range.end))
    .reduce((a, t) => a + t.amount, 0);
  const review = all
    .filter((t) => !t.reviewed && !t.internal && t.amount !== 0 && t.date >= addDays(today, -14))
    .sort((a, b) => b.date.localeCompare(a.date));
  const periodName = key === "month" ? "This month" : key === "last" ? "Last month" : "Last 90 days";
  const beforeName = key === "month" ? "Last month" : key === "last" ? "Month before" : "90 days before";
  const filtered = Boolean(sp.cat || q);

  return (
    <div className="space-y-5">
      <PageTitle
        sub={
          r.prevTotal > 0
            ? Math.abs(diff) < 10
              ? `About the same as ${range.prevLabel}.`
              : `${usd(Math.abs(diff), { cents: false })} ${diff > 0 ? "more" : "less"} than ${range.prevLabel}.`
            : undefined
        }
      >
        You spent {usd(r.total, { cents: false })} {range.label}.
      </PageTitle>

      <nav className="segmented" aria-label="Period">
        {PERIODS.map((p) => (
          <Link key={p.key} href={href({ p: p.key, cat: null })} aria-current={p.key === key ? "page" : undefined}>
            {p.label}
          </Link>
        ))}
      </nav>

      {!filtered ? <ReviewQueue txns={review} /> : null}

      {!filtered ? (
        <Section title={`${periodName} vs ${beforeName.toLowerCase()}`}>
          <PaceChart now={nowLine} before={beforeLine} nowLabel={periodName} beforeLabel={beforeName} />
          <div className="mt-4 grid grid-cols-2 gap-3 border-t-2 border-dashed border-[var(--hair)] pt-3 text-sm">
            <div>
              <div className="text-ink-2">Came in</div>
              <div className="display num text-xl font-semibold">{usd(cameIn, { cents: false })}</div>
            </div>
            <div>
              <div className="text-ink-2">Went out</div>
              <div className="display num text-xl font-semibold">{usd(r.total, { cents: false })}</div>
            </div>
          </div>
          <p className="mt-2 text-sm">
            {cameIn <= 0
              ? "No paychecks in yet this period."
              : r.total > cameIn
                ? `${usd(r.total - cameIn, { cents: false })} more went out than came in.`
                : `You kept ${usd(cameIn - r.total, { cents: false })} of what came in.`}
          </p>
          <NotCounted />
        </Section>
      ) : null}

      {key === "month" && !filtered ? (
        <Suspense fallback={null}>
          <ThisWeek />
        </Suspense>
      ) : null}

      <Section
        title="Where it went"
        action={
          sp.cat ? (
            <Link href={href({ cat: null })} className="btn press text-xs">
              Show all
            </Link>
          ) : (
            <Link href="/budgets" className="btn press text-xs">
              Budgets
            </Link>
          )
        }
      >
        {r.categories.length ? (
          <CategoryBars rows={r.categories.slice(0, sp.cat ? 20 : 6)} total={r.total} hrefFor={(c) => href({ cat: c }) + "#list"} selected={sp.cat} />
        ) : (
          <Empty>No charges yet.</Empty>
        )}
        {r.merchants.length ? (
          <div className="mt-5 border-t-2 border-dashed border-[var(--hair)] pt-3">
            <div className="mb-2 text-sm text-ink-2">Most often</div>
            <ol className="space-y-2 text-sm">
              {r.merchants
                .slice()
                .sort((a, b) => b.count - a.count || b.total - a.total)
                .slice(0, 3)
                .map((m) => {
                  const logo = list.find((t) => displayName(t) === m.name)?.logoUrl;
                  return (
                    <li key={m.name}>
                      <Link href={href({ cat: null, q: m.name }) + "#list"} className="press flex min-h-11 items-center gap-3">
                        <Avatar name={m.name} src={logo} />
                        <span className="min-w-0 flex-1 truncate font-semibold">{m.name}</span>
                        <span className="text-xs text-ink-2">{m.count}×</span>
                        <span className="num w-16 text-right">{usd(m.total, { cents: false })}</span>
                      </Link>
                    </li>
                  );
                })}
            </ol>
          </div>
        ) : null}
        <p className="mt-4 text-xs text-ink-2">Chips compare with {range.prevLabel}. Tap a row to see its charges.</p>
      </Section>

      {r.insights.length && !filtered ? (
        <Section title="Worth knowing">
          <ul className="space-y-3">
            {r.insights.map((i) => {
              const link = i.href ? (i.href.cat ? href({ cat: i.href.cat }) : href({ cat: null, q: i.href.q })) + "#list" : null;
              const body = (
                <>
                  <span className="display num shrink-0 text-lg font-semibold">{i.stat}</span>
                  <span className="text-sm text-ink-2">{i.text}</span>
                </>
              );
              return (
                <li key={i.text}>
                  {link ? (
                    <Link href={link} className="press flex flex-wrap items-baseline gap-x-2">
                      {body}
                    </Link>
                  ) : (
                    <div className="flex flex-wrap items-baseline gap-x-2">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </Section>
      ) : null}

      <div id="list" className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <h2 className="display text-2xl font-semibold">
          {sp.cat ? label(sp.cat) : q ? `“${sp.q}” in the last 2 years` : "Every charge"}
          {sp.cat || q ? (
            <Link href={href({ cat: null }) + "#list"} className="ml-2 inline-block py-2 align-middle text-xs font-bold text-ink-2 underline">
              clear
            </Link>
          ) : null}
        </h2>
        <form className="flex gap-2">
          {key !== "month" ? <input type="hidden" name="p" value={key} /> : null}
          {sp.cat ? <input type="hidden" name="cat" value={sp.cat} /> : null}
          <input className="input w-52" name="q" type="search" placeholder="Search a place or note…" defaultValue={sp.q} maxLength={80} aria-label="Search charges" />
        </form>
      </div>

      {list.length === 0 ? <div className="card"><Empty>{q || sp.cat ? "No charges match." : "No charges yet."}</Empty></div> : null}
      <div className="space-y-4">
        {[...byDay.entries()].map(([day, txns]) => {
          const dayTotal = round2(txns.filter(countsAsSpending).reduce((s, t) => s + t.amount, 0));
          return (
            <section key={day}>
              <div className="mb-1.5 flex items-baseline justify-between px-1 text-xs font-bold uppercase tracking-wide text-ink-2">
                <span>{dayLabel(day, today)}</span>
                <span className="num">{dayTotal > 0 ? usd(dayTotal, { cents: true }) : ""}</span>
              </div>
              <div className="card divide-y divide-[var(--hair)]">
                {txns.map((t) => {
                  return (
                    <details key={t.id} className="px-4 py-2.5">
                      <summary className="press flex cursor-pointer list-none items-center gap-3">
                        <ChargeLine t={t} />
                      </summary>
                      <div className="mt-3 flex flex-wrap items-end gap-3 pl-11 text-sm">
                        <form action={updateTransaction} className="flex flex-wrap items-center gap-2">
                          <input type="hidden" name="txnId" value={t.id} />
                          <select className="input" name="category" defaultValue={t.categoryOverride ?? ""} aria-label="Category">
                            <option value="">Auto: {label(t.category)}</option>
                            {Object.keys(CATEGORY_LABELS).map((c) => (
                              <option key={c} value={c}>
                                {label(c)}
                              </option>
                            ))}
                          </select>
                          <input className="input w-56" name="note" placeholder="Note, e.g. flight to Florida" defaultValue={t.note ?? ""} maxLength={80} aria-label="Note" />
                          <label className="flex items-center gap-1.5 text-ink-2">
                            <input type="checkbox" name="excluded" defaultChecked={t.excluded} /> Not counted
                          </label>
                          <SubmitButton pendingText="Saving…">Save</SubmitButton>
                        </form>
                        {trips.length ? (
                          <form action={tagToTrip} className="flex items-center gap-2">
                            <input type="hidden" name="txnId" value={t.id} />
                            <select className="input" name="tripId" defaultValue={t.tripId ?? ""} aria-label="Trip">
                              <option value="">No trip</option>
                              {trips.map((tr) => (
                                <option key={tr.id} value={tr.id}>
                                  {tr.name}
                                </option>
                              ))}
                            </select>
                            <SubmitButton pendingText="Saving…">Set trip</SubmitButton>
                          </form>
                        ) : null}
                        <span className="w-full text-xs text-ink-2">
                          {t.name}
                          {t.city ? ` · ${t.city}${t.region ? `, ${t.region}` : ""}` : ""}
                        </span>
                      </div>
                    </details>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
