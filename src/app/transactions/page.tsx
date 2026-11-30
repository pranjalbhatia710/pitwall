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
import { Avatar, CategoryBars, ChargeLine, Empty, NotCounted, PageTitle, Section } from "@/components/charts";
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

  return (
    <div className="space-y-6">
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
      <NotCounted />

      <nav className="flex gap-2" aria-label="Period">
        {PERIODS.map((p) => (
          <Link key={p.key} href={href({ p: p.key, cat: null })} aria-current={p.key === key ? "page" : undefined} className={`btn press text-xs ${p.key === key ? "btn-primary" : ""}`}>
            {p.label}
          </Link>
        ))}
      </nav>

      {key === "month" && !sp.cat && !q ? (
        <Suspense fallback={null}>
          <ThisWeek />
        </Suspense>
      ) : null}

      {r.insights.length ? (
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {r.insights.map((i) => {
            const link = i.href ? (i.href.cat ? href({ cat: i.href.cat }) : href({ cat: null, q: i.href.q })) + "#list" : null;
            const body = (
              <>
                <div className="display num text-2xl font-semibold leading-tight">{i.stat}</div>
                <p className="mt-1 text-sm text-ink-2">{i.text}</p>
                {link ? <span className="mt-1 inline-block py-2 text-xs font-bold underline">See charges</span> : null}
              </>
            );
            const cls = "card block p-4";
            return link ? (
              <Link key={i.text} href={link} className={`${cls} press`}>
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

      <div className="grid grid-cols-1 gap-5 md:grid-cols-[1.4fr_1fr]">
        <Section
          title="By category"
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
            <CategoryBars rows={r.categories} total={r.total} hrefFor={(c) => href({ cat: c }) + "#list"} selected={sp.cat} />
          ) : (
            <Empty>No charges yet.</Empty>
          )}
          <p className="mt-4 text-xs text-ink-2">Chips compare with {range.prevLabel}.</p>
        </Section>

        <Section title="Top places">
          {r.merchants.length ? (
            <ol className="space-y-2.5 text-sm">
              {r.merchants.map((m) => {
                const logo = list.find((t) => displayName(t) === m.name)?.logoUrl;
                return (
                  <li key={m.name}>
                    <Link href={href({ cat: null, q: m.name }) + "#list"} className="press flex items-center gap-3">
                      <Avatar name={m.name} src={logo} />
                      <span className="min-w-0 flex-1 truncate font-semibold">{m.name}</span>
                      <span className="text-xs text-ink-2">×{m.count}</span>
                      <span className="num w-20 text-right">{usd(m.total, { cents: false })}</span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          ) : (
            <Empty>No charges yet.</Empty>
          )}
        </Section>
      </div>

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
