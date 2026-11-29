import { Suspense } from "react";
import { connection } from "next/server";
import { getTrips, getTxns } from "@/lib/queries";
import { addDays, prettyDate, todayIn } from "@/lib/dates";
import { CATEGORY_LABELS, countsAsSpending, displayName, effectiveCategory, label, spend, usd } from "@/lib/money";
import { Empty } from "@/components/charts";
import { SubmitButton } from "@/components/client";
import { tagToTrip, updateTransaction } from "../actions";

type SP = Promise<{ q?: string; cat?: string; days?: string }>;

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<p className="text-sm text-ink-2">Loading…</p>}>
      <Transactions searchParams={searchParams} />
    </Suspense>
  );
}

async function Transactions({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const days = Math.min(730, Math.max(7, Number(sp.days) || 60));
  const today = todayIn();
  const [all, trips] = await Promise.all([getTxns(addDays(today, -days)), getTrips()]);
  const q = (sp.q ?? "").toLowerCase().trim();
  const list = all.filter(
    (t) => (!q || `${t.name} ${t.merchant ?? ""}`.toLowerCase().includes(q)) && (!sp.cat || effectiveCategory(t) === sp.cat),
  );

  return (
    <div className="space-y-4">
      <form className="flex flex-wrap items-center gap-2">
        <input className="input min-w-48 flex-1" name="q" placeholder="Search merchant…" defaultValue={sp.q} />
        <select className="input" name="cat" defaultValue={sp.cat ?? ""}>
          <option value="">All categories</option>
          {Object.keys(CATEGORY_LABELS).map((c) => (
            <option key={c} value={c}>
              {label(c)}
            </option>
          ))}
        </select>
        <select className="input" name="days" defaultValue={String(days)}>
          {[30, 60, 90, 180, 365, 730].map((d) => (
            <option key={d} value={d}>
              Last {d} days
            </option>
          ))}
        </select>
        <button className="btn">Filter</button>
      </form>

      <p className="text-sm text-ink-2">
        {list.length} transactions · <span className="num text-ink">{usd(spend(list))}</span> counted as spending
      </p>

      <div className="card divide-y divide-[var(--hair)]">
        {list.length === 0 ? <Empty>No transactions match.</Empty> : null}
        {list.slice(0, 500).map((t) => {
          const cat = effectiveCategory(t);
          const counted = countsAsSpending(t);
          return (
            <details key={t.id} className="group px-4 py-2.5">
              <summary className="flex cursor-pointer list-none items-center gap-3 text-sm">
                <span className="w-14 shrink-0 text-ink-2">{prettyDate(t.date)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {displayName(t)}
                  {t.pending ? <span className="ml-1 text-xs text-ink-2">(pending)</span> : null}
                  {t.city ? <span className="ml-1 text-xs text-ink-2">· {t.city}{t.region ? `, ${t.region}` : ""}</span> : null}
                </span>
                <span className="hidden w-32 shrink-0 truncate text-ink-2 sm:block">{label(cat)}</span>
                <span className={`num w-24 shrink-0 text-right ${t.amount < 0 ? "text-good-text" : ""} ${counted ? "" : "opacity-50"}`}>
                  {t.amount < 0 ? "+" : ""}
                  {usd(Math.abs(t.amount))}
                </span>
              </summary>
              <div className="mt-2 flex flex-wrap items-end gap-3 pl-16 text-sm">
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
                <span className="text-xs text-ink-2">{t.name}</span>
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}
