import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { getTrips } from "@/lib/queries";
import { getMarkedTxns } from "@/lib/overview";
import { addDays, inRange, prettyDate, todayIn } from "@/lib/dates";
import { CATEGORY_LABELS, countsAsSpending, displayName, effectiveCategory, isRentOrTuition, label, round2, usd } from "@/lib/money";
import { buildReport, periodRange, type PeriodKey } from "@/lib/analytics/report";
import type { Txn } from "@/lib/types";
import { Avatar, DeltaChip, Empty, Section } from "@/components/charts";
import { SubmitButton } from "@/components/client";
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
  const sp = await searchParams;
  const key: PeriodKey = sp.p === "last" || sp.p === "90" ? sp.p : "month";
  const today = todayIn();
  const range = periodRange(key, today);
  const q = (sp.q ?? "").toLowerCase().trim().slice(0, 80);
  // A search looks through everything synced (up to two years), not just this period.
  const [all, trips] = await Promise.all([getMarkedTxns(q ? addDays(today, -730) : addDays(range.prevStart, -95)), getTrips()]);
  const r = buildReport(all, range);
  const max = Math.max(1, ...r.categories.map((c) => c.total));

  const list = all.filter(
    (t) =>
      (q ? true : inRange(t.date, range.start, range.end)) &&
      (!q || `${t.name} ${t.merchant ?? ""}`.toLowerCase().includes(q)) &&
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {PERIODS.map((p) => (
            <Link key={p.key} href={href({ p: p.key, cat: null })} className={`btn text-xs ${p.key === key ? "btn-primary" : ""}`}>
              {p.label}
            </Link>
          ))}
        </div>
      </div>

      <header>
        <p className="text-sm font-bold uppercase tracking-wide text-ink-2">Spent {range.label}</p>
        <h1 className="display num text-5xl font-semibold leading-none md:text-6xl">{usd(r.total, { cents: false })}</h1>
        <p className="mt-2 text-sm text-ink-2">
          {r.prevTotal > 0
            ? `${Math.abs(diff) < 10 ? "About the same as" : `${usd(Math.abs(diff), { cents: false })} ${diff > 0 ? "more than" : "less than"}`} ${range.prevLabel}. `
            : ""}
          Rent, tuition and moves between your own accounts aren&apos;t counted.
        </p>
      </header>

      {r.insights.length ? (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {r.insights.map((i, n) => {
            const link = i.href ? (i.href.cat ? href({ cat: i.href.cat }) : href({ cat: null, q: i.href.q })) + "#list" : null;
            const body = (
              <>
                <div className="display num text-2xl font-semibold leading-tight">{i.stat}</div>
                <p className="mt-1 text-sm text-ink-2">{i.text}</p>
                {link ? <span className="mt-2 inline-block text-xs font-bold underline">See charges</span> : null}
              </>
            );
            const cls = `card block p-4 ${n === 0 ? "bg-sun" : ""}`;
            return link ? (
              <Link key={i.text} href={link} className={`${cls} transition-transform hover:-translate-y-0.5`}>
                {body}
              </Link>
            ) : (
              <div key={i.text} className={cls}>
                {body}
              </div>
            );
          })}
        </section>
      ) : null}

      <div className="grid gap-5 md:grid-cols-[1.4fr_1fr]">
        <Section title="By category" action={sp.cat ? <Link href={href({ cat: null })} className="btn text-xs">Show all</Link> : null}>
          {r.categories.length ? (
            <ul className="space-y-3.5">
              {r.categories.map((c) => (
                <li key={c.category}>
                  <Link
                    href={href({ cat: c.category }) + "#list"}
                    className={`block rounded-lg ${sp.cat === c.category ? "outline outline-2 outline-offset-4 outline-[var(--accent)]" : ""}`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                      <span className="font-semibold">{label(c.category)}</span>
                      <span className="num flex items-center gap-2">
                        {usd(c.total)} <DeltaChip now={c.total} before={c.prev} />
                      </span>
                    </div>
                    <div className="track">
                      <div className="bg-bar" style={{ width: `${Math.max(c.total > 0 ? 3 : 0, (c.total / max) * 100)}%` }} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No spending in this period.</Empty>
          )}
          <p className="mt-4 text-xs text-ink-2">Chips compare with {range.prevLabel}. Tap a category to see its charges.</p>
        </Section>

        <Section title="Top places">
          {r.merchants.length ? (
            <ol className="space-y-2.5 text-sm">
              {r.merchants.map((m) => {
                const logo = list.find((t) => displayName(t) === m.name)?.logoUrl;
                return (
                  <li key={m.name}>
                    <Link href={href({ cat: null, q: m.name }) + "#list"} className="flex items-center gap-3">
                      <Avatar name={m.name} src={logo} />
                      <span className="min-w-0 flex-1 truncate font-semibold">{m.name}</span>
                      <span className="text-xs text-ink-2">×{m.count}</span>
                      <span className="num w-20 text-right">{usd(m.total)}</span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          ) : (
            <Empty>Nothing yet.</Empty>
          )}
        </Section>
      </div>

      <div id="list" className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <h2 className="display text-2xl font-semibold">
          {sp.cat ? label(sp.cat) : q ? `“${sp.q}” in the last 2 years` : "Every charge"}
          {sp.cat || q ? (
            <Link href={href({ cat: null }) + "#list"} className="ml-2 align-middle text-xs font-bold text-ink-2 underline">
              clear
            </Link>
          ) : null}
        </h2>
        <form className="flex gap-2">
          {key !== "month" ? <input type="hidden" name="p" value={key} /> : null}
          {sp.cat ? <input type="hidden" name="cat" value={sp.cat} /> : null}
          <input className="input w-52" name="q" placeholder="Search a place…" defaultValue={sp.q} />
        </form>
      </div>

      {list.length === 0 ? <div className="card"><Empty>No charges match.</Empty></div> : null}
      <div className="space-y-4">
        {[...byDay.entries()].map(([day, txns]) => {
          const dayTotal = round2(txns.filter(countsAsSpending).reduce((s, t) => s + t.amount, 0));
          return (
            <section key={day}>
              <div className="mb-1.5 flex items-baseline justify-between px-1 text-xs font-bold uppercase tracking-wide text-ink-2">
                <span>{dayLabel(day, today)}</span>
                <span className="num">{dayTotal > 0 ? usd(dayTotal) : ""}</span>
              </div>
              <div className="card divide-y divide-[var(--hair)]">
                {txns.map((t) => {
                  const counted = countsAsSpending(t);
                  return (
                    <details key={t.id} className="px-4 py-2.5">
                      <summary className="flex cursor-pointer list-none items-center gap-3 text-sm">
                        <Avatar name={displayName(t)} src={t.logoUrl} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{displayName(t)}</span>
                          <span className="block truncate text-xs text-ink-2">
                            {label(effectiveCategory(t))}
                            {t.pending ? " · pending" : ""}
                            {t.refunded ? (t.amount > 0 ? " · refunded" : " · refund") : ""}
                            {!counted ? ` · ${t.internal ? "between your accounts" : isRentOrTuition(t) ? "rent/tuition" : "not counted"}` : ""}
                          </span>
                        </span>
                        <span className={`num shrink-0 text-right font-semibold ${t.amount < 0 ? "text-good-text" : ""} ${counted ? "" : "opacity-50"}`}>
                          {t.amount < 0 ? "+" : ""}
                          {usd(Math.abs(t.amount))}
                        </span>
                      </summary>
                      <div className="mt-3 flex flex-wrap items-end gap-3 pl-11 text-sm">
                        <form action={updateTransaction} className="flex flex-wrap items-center gap-2">
                          <input type="hidden" name="txnId" value={t.id} />
                          <select className="input" name="category" defaultValue={t.categoryOverride ?? ""}>
                            <option value="">Auto: {label(t.category)}</option>
                            {Object.keys(CATEGORY_LABELS).map((c) => (
                              <option key={c} value={c}>
                                {label(c)}
                              </option>
                            ))}
                          </select>
                          <label className="flex items-center gap-1.5 text-ink-2">
                            <input type="checkbox" name="excluded" defaultChecked={t.excluded} /> Don&apos;t count
                          </label>
                          <SubmitButton pendingText="Saving…">Save</SubmitButton>
                        </form>
                        {trips.length ? (
                          <form action={tagToTrip} className="flex items-center gap-2">
                            <input type="hidden" name="txnId" value={t.id} />
                            <select className="input" name="tripId" defaultValue={t.tripId ?? ""}>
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
