import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { requirePageSession } from "@/lib/auth";
import { loadOverview } from "@/lib/overview";
import { getAllTripCosts, getTrips } from "@/lib/queries";
import { monthLabel, prettyDate } from "@/lib/dates";
import { usd } from "@/lib/money";
import { housingBetween, leaseForecast, type BillStatus, type Entry } from "@/lib/analytics/housing";
import { leaseBreakdown, leaseTerms } from "@/lib/analytics/lease";
import { earned, paidToSchool, recentTerms, schoolName, travel, type Line } from "@/lib/analytics/semester";
import { outflow } from "@/lib/analytics/outflow";
import { HomeSkeleton, OutflowCard, PageTitle, Section } from "@/components/charts";
import { SubmitButton } from "@/components/client";
import { addBill, addLedgerEntry, removeBill, removeLedgerEntry } from "../actions";

export const metadata = { title: "Semester · pitwall" };

type SP = Promise<{ term?: string }>;

export default function SemesterPage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <Semester searchParams={searchParams} />
    </Suspense>
  );
}

const $ = (n: number) => usd(n, { cents: true });
const whole = (n: number) => usd(n, { cents: false });

async function Semester({ searchParams }: { searchParams: SP }) {
  await connection();
  await requirePageSession();
  const sp = await searchParams;
  const [o, trips, costs] = await Promise.all([loadOverview(), getTrips(), getAllTripCosts()]);
  const terms = recentTerms(o.today, 3);
  const term = terms.find((t) => t.key === sp.term) ?? terms[0];
  const current = term.key === terms[0].key;

  const rent = housingBetween(o.rent, term.start, term.end);
  const lease = leaseForecast(o.rent, o.today);
  const leaseT = leaseTerms();
  const note = leaseT ? leaseBreakdown(leaseT, o.rent, o.today) : null;
  const schoolLabel = `Paid to ${schoolName()}`;
  const school = paidToSchool(o.txns, o.entries, term);
  const pay = earned(o.txns, o.entries, term);
  const trav = travel(o.txns, o.entries, term, costs, trips);
  const out = outflow({ txns: o.txns, housing: o.rent, entries: o.entries, tripCosts: costs, trips }, term.start, term.end);
  const monthOut = outflow({ txns: o.txns, housing: o.rent, entries: o.entries, tripCosts: costs, trips }, `${o.today.slice(0, 7)}-01`, o.today);
  const entriesOf = (kind: string) => o.entries.filter((e) => e.kind === kind && e.date >= term.start && e.date <= term.end);
  // Bills owed now belong to the current term.
  const owed = current ? o.rent.unpaid : [];
  const byDue = [...new Set(owed.map((b) => b.dueOn))].sort().map((d) => ({ dueOn: d, bills: owed.filter((b) => b.dueOn === d) }));

  const tiles: [string, string, number, string][] = [
    ["Earned", "#earned", pay.total, "came in"],
    [schoolLabel, "#school", school.total, "tuition, fees, campus"],
    ["Rent and utilities", "#rent", rent.paidTotal, "your share paid"],
    ["Travel", "#travel", trav.total, "flights, rides, all of it"],
  ];

  return (
    <div className="space-y-5">
      <PageTitle sub={term.note ? `${term.note}. Totals from your banks plus anything you add.` : "The big totals, from your banks plus anything you add."}>
        {current ? `${term.label} so far` : term.label}
      </PageTitle>

      <nav className="segmented" aria-label="Semester">
        {terms.map((t) => (
          <Link key={t.key} href={`/semester?term=${t.key}`} aria-current={t.key === term.key ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>

      <OutflowCard title={current ? `${term.label} so far` : term.label} o={out} school={schoolName()} />
      {current ? <OutflowCard title={`${monthLabel(o.today)} so far`} o={monthOut} school={schoolName()} /> : null}

      <div className="grid grid-cols-2 gap-3">
        {tiles.map(([label, href, value, sub]) => (
          <a key={label} href={href} className="card press block p-4">
            <div className="text-xs font-bold text-ink-2">{label}</div>
            <div className="display num mt-1 text-2xl font-semibold">{whole(value)}</div>
            <div className="text-xs text-ink-2">{sub}</div>
          </a>
        ))}
      </div>

      {note && current ? <LeaseNote rows={note.rows} total={note.total} perMonth={note.perMonth} estimate={note.estimate} /> : null}

      <div id="rent" className="scroll-mt-4">
        <Section title="Rent and utilities">
          <p className="mb-3 text-sm text-ink-2">Everything paid to your landlord, your share only. Shared bills count half.</p>
          {byDue.map(({ dueOn, bills }) => (
            <OwedBlock key={dueOn} dueOn={dueOn} bills={bills} />
          ))}
          {rent.months.length ? (
            <ul className="divide-y divide-[var(--hair)]">
              {rent.months.map((m) => (
                <li key={m.month} className="py-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="font-semibold">{m.label}</span>
                    <span className="num font-semibold">{$(m.total)}</span>
                  </div>
                  <ul className="mt-0.5 space-y-0.5 text-xs text-ink-2">
                    {m.payments.map((p) => (
                      <li key={p.key} className="flex justify-between gap-3">
                        <span className="min-w-0 truncate">
                          {p.label}
                          {" · "}
                          {prettyDate(p.date)}
                        </span>
                        <span className="num shrink-0">{$(p.amount)}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm">No rent payments this semester yet.</p>
          )}
          {rent.months.length ? (
            <p className="mt-2 flex justify-between border-t-2 border-ink pt-2 text-sm font-bold">
              <span>Paid this semester</span>
              <span className="num">{$(rent.paidTotal)}</span>
            </p>
          ) : null}
          {current && lease.monthsLeft > 0 && lease.rentPerMonth > 0 ? (
            <div className="mt-4 rounded-2xl border-2 border-dashed border-[var(--hair)] p-3 text-sm">
              <div className="flex justify-between gap-3 font-bold">
                <span>
                  Rest of the lease, {monthLabel(`${lease.from}-01`)}–{monthLabel(lease.end)}
                </span>
                <span className="num">about {whole(lease.total)}</span>
              </div>
              <ul className="mt-1 space-y-0.5 text-ink-2">
                <li className="flex justify-between gap-3">
                  <span>
                    Rent and fees, {lease.monthsLeft} × {$(lease.rentPerMonth)}
                  </span>
                  <span className="num">{$(lease.monthsLeft * lease.rentPerMonth)}</span>
                </li>
                {lease.utilitiesPerMonth ? (
                  <li className="flex justify-between gap-3">
                    <span>
                      Utilities, {lease.monthsLeft} × about {$(lease.utilitiesPerMonth)}
                      {lease.utilitiesFrom && (lease.utilitiesFrom.covers ?? 1) > 1 ? ` (latest bill covered ${lease.utilitiesFrom.covers} months)` : ""}
                    </span>
                    <span className="num">{$(lease.monthsLeft * lease.utilitiesPerMonth)}</span>
                  </li>
                ) : null}
                {lease.owedNow ? (
                  <li className="flex justify-between gap-3">
                    <span>Bills owed now</span>
                    <span className="num">{$(lease.owedNow)}</span>
                  </li>
                ) : null}
              </ul>
              <p className="mt-2 text-xs text-ink-2">
                Whole lease: about {whole(lease.wholeLease)} ({whole(lease.paidSoFar)} paid so far). Utilities use your latest bill; winter heating can push them up.
              </p>
            </div>
          ) : null}
          <BillForm bills={o.rent.bills} today={o.today} />
          <EntryForm kind="rent" entries={entriesOf("rent")} today={o.today} title="Add a payment the bank doesn't show" placeholder="First month, paid through roommate" allowNegative />
        </Section>
      </div>

      <div id="school" className="scroll-mt-4">
        <Section title={schoolLabel}>
          <Lines lines={school.lines} empty="Nothing paid this semester yet." />
          <Total label="Paid this semester" value={school.total} />
          <EntryForm kind="school" entries={entriesOf("school")} today={o.today} title="Add a payment the bank doesn't show" placeholder="Tuition, paid by parents" allowNegative />
        </Section>
      </div>

      <div id="earned" className="scroll-mt-4">
        <Section title="Earned">
          <Lines lines={pay.lines} empty="No pay this semester yet." countWord="paycheck" open />
          <Total label="Came in this semester" value={pay.total} />
          <p className="mt-1 text-xs text-ink-2">Paychecks count toward the term you worked them, so one paid in early August is summer pay.</p>
          <EntryForm kind="earned" entries={entriesOf("earned")} today={o.today} title="Add pay the bank doesn't show" placeholder="Tutoring, paid in cash" />
        </Section>
      </div>

      <div id="travel" className="scroll-mt-4">
        <Section
          title="Travel"
          action={
            <Link href="/trips" className="btn press text-xs">
              Trips
            </Link>
          }
        >
          <SubTotal label="Flights and hotels" value={trav.flights.total} />
          <Lines lines={trav.flights.lines} empty="None this semester." />
          <SubTotal label="Rides and transport" value={trav.rides.total} />
          <Lines lines={trav.rides.lines} empty="None this semester." max={6} />
          {trav.elsewhere.items.length ? (
            <>
              <SubTotal label="Paid another way" value={trav.elsewhere.total} />
              <ul className="divide-y divide-[var(--hair)] text-sm">
                {trav.elsewhere.items.map((i) => (
                  <li key={i.key} className="flex justify-between gap-3 py-1.5">
                    <span className="min-w-0 truncate">{i.name}</span>
                    <span className="num shrink-0">{$(i.amount)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <Total label="Travel this semester" value={trav.total} />
          <EntryForm kind="travel" entries={entriesOf("travel")} today={o.today} title="Add travel the bank doesn't show" placeholder="Flight, a friend paid" />
        </Section>
      </div>
    </div>
  );
}

/** The whole lease on a sticky note: your half of every line, from the lease terms and the utility bills. */
function LeaseNote({ rows, total, perMonth, estimate }: { rows: { label: string; how: string; amount: number; estimate?: boolean }[]; total: number; perMonth: number; estimate: boolean }) {
  const t = (n: number, est?: boolean) => `${est ? "~" : ""}${whole(n)}`;
  return (
    <aside className="sticky-note relative mx-1 rounded-md border-2 border-ink bg-sun px-5 pt-6 pb-4 shadow-[3px_4px_0_var(--ink)]" aria-label="Whole lease, your half">
      <span aria-hidden className="absolute -top-3 left-1/2 h-6 w-24 -translate-x-1/2 rotate-[-3deg] rounded-sm border-2 border-ink/40 bg-white/60" />
      <h2 className="display text-xl font-semibold">Whole lease, your half</h2>
      <table className="mt-3 w-full text-sm">
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-b border-dashed border-ink/25 align-top">
              <td className="py-1.5 pr-2">
                {r.label}
                <div className="text-xs text-ink-2 sm:hidden">{r.how}</div>
              </td>
              <td className="hidden py-1.5 pr-2 text-ink-2 sm:table-cell">{r.how}</td>
              <td className="num py-1.5 text-right whitespace-nowrap">{t(r.amount, r.estimate)}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <td className="pt-2">Total</td>
            <td className="hidden sm:table-cell" />
            <td className="num pt-2 text-right whitespace-nowrap">{t(total, estimate)}</td>
          </tr>
        </tbody>
      </table>
      <p className="mt-2 text-xs text-ink-2">About {whole(perMonth)} a month, all in.</p>
    </aside>
  );
}

function OwedBlock({ dueOn, bills }: { dueOn: string; bills: BillStatus[] }) {
  const days = bills[0].daysLeft;
  const total = bills.reduce((s, b) => s + b.share, 0);
  const autopay = bills.every((b) => b.autopay);
  const when = `due ${prettyDate(dueOn)}${days < 0 ? `, ${-days} day${days === -1 ? "" : "s"} late` : days === 0 ? ", today" : ""}`;
  return (
    <div className={`mb-3 rounded-2xl border-2 border-ink p-3 text-sm ${autopay && days > -5 ? "bg-surface" : "bg-sun"}`}>
      <div className="flex justify-between gap-3 font-bold">
        <span>
          You owe {$(total)}, {when}
        </span>
      </div>
      <ul className="mt-1 space-y-0.5">
        {bills.map((b) => (
          <li key={b.id} className="flex justify-between gap-3">
            <span className="min-w-0">
              {b.name}
              {b.split > 1 ? <span className="text-ink-2"> · half of {$(b.amount)}</span> : null}
            </span>
            <span className="num shrink-0">{$(b.share)}</span>
          </li>
        ))}
      </ul>
      {autopay ? <p className="mt-1 text-xs text-ink-2">Autopay should cover this.</p> : null}
    </div>
  );
}

/** One row per place. A place with several charges opens to show each one (open by default with `open`). */
function Lines({ lines, empty, max = 8, countWord = "charge", open = false }: { lines: Line[]; empty: string; max?: number; countWord?: string; open?: boolean }) {
  if (!lines.length) return <p className="mb-2 text-sm text-ink-2">{empty}</p>;
  const shown = lines.slice(0, max);
  const rest = lines.slice(max);
  return (
    <ul className="mb-2 divide-y divide-[var(--hair)] text-sm">
      {shown.map((l) =>
        l.count > 1 ? (
          <li key={l.name}>
            <details open={open} className="group">
              <summary className="press flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-1.5">
                <span className="min-w-0">
                  {l.name}
                  <span className="text-ink-2">
                    {" "}
                    · {l.count} {countWord}s <span aria-hidden className="inline-block transition-transform group-open:rotate-90">›</span>
                  </span>
                </span>
                <span className="num shrink-0">{$(l.total)}</span>
              </summary>
              <ul className="mb-2 space-y-1 border-l-2 border-[var(--hair)] pl-3 text-xs text-ink-2">
                {l.items.map((i) => (
                  <li key={i.key} className="flex justify-between gap-3">
                    <span>{prettyDate(i.date)}</span>
                    <span className="num">{$(i.amount)}</span>
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ) : (
          <li key={l.name} className="flex min-h-11 items-center justify-between gap-3 py-1.5">
            <span className="min-w-0">
              {l.name}
              <span className="text-ink-2"> · {prettyDate(l.items[0].date)}</span>
            </span>
            <span className="num shrink-0">{$(l.total)}</span>
          </li>
        ),
      )}
      {rest.length ? (
        <li className="flex justify-between gap-3 py-1.5 text-ink-2">
          <span>
            {rest.length} more {rest.length === 1 ? "place" : "places"}
          </span>
          <span className="num">{$(rest.reduce((s, l) => s + l.total, 0))}</span>
        </li>
      ) : null}
    </ul>
  );
}

function SubTotal({ label, value }: { label: string; value: number }) {
  return (
    <div className="mt-3 mb-1 flex justify-between gap-3 text-sm font-semibold">
      <span>{label}</span>
      <span className="num">{$(value)}</span>
    </div>
  );
}

function Total({ label, value }: { label: string; value: number }) {
  return (
    <p className="mt-2 flex justify-between border-t-2 border-ink pt-2 text-sm font-bold">
      <span>{label}</span>
      <span className="num">{$(value)}</span>
    </p>
  );
}

function EntryForm({ kind, entries, today, title, placeholder, allowNegative }: { kind: string; entries: Entry[]; today: string; title: string; placeholder: string; allowNegative?: boolean }) {
  return (
    <details className="mt-3">
      <summary className="press cursor-pointer list-none text-sm font-semibold underline">{title}</summary>
      <form action={addLedgerEntry} className="mt-2 grid gap-2 text-sm sm:grid-cols-[1fr_8rem_10rem_auto]">
        <input type="hidden" name="kind" value={kind} />
        <input className="input" name="name" placeholder={placeholder} required maxLength={60} aria-label="What it was" />
        <input className="input" name="amount" type="number" step="0.01" min={allowNegative ? undefined : "0.01"} placeholder="Amount" required aria-label="Amount" />
        <input className="input" type="date" name="date" defaultValue={today} required aria-label="Date" />
        <SubmitButton pendingText="Adding…">Add</SubmitButton>
      </form>
      {allowNegative ? <p className="mt-1 text-xs text-ink-2">Use a minus amount for money paid back to you.</p> : null}
      {entries.length ? (
        <ul className="mt-2 divide-y divide-[var(--hair)] border-t-2 border-dashed border-[var(--hair)] text-sm">
          {entries.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-2 py-1.5">
              <span className="min-w-0 truncate">
                {e.name} <span className="text-xs text-ink-2">· {prettyDate(e.date)}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="num">{$(e.amount)}</span>
                <form action={removeLedgerEntry}>
                  <input type="hidden" name="id" value={e.id} />
                  <SubmitButton className="btn press text-xs" pendingText="…">
                    Remove
                  </SubmitButton>
                </form>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}

function BillForm({ bills, today }: { bills: BillStatus[]; today: string }) {
  return (
    <details className="mt-3">
      <summary className="press cursor-pointer list-none text-sm font-semibold underline">Add a bill (from email or the portal)</summary>
      <form action={addBill} className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
        <input className="input" name="name" defaultValue="Utility bill" maxLength={60} aria-label="What it is" />
        <input className="input" name="amount" type="number" min="0.01" step="0.01" placeholder="Full amount" required aria-label="Full amount" />
        <label className="flex items-center gap-2">
          <span className="w-16 shrink-0">Billed</span>
          <input className="input w-full" type="date" name="issuedOn" defaultValue={today} aria-label="Billed on" />
        </label>
        <label className="flex items-center gap-2">
          <span className="w-16 shrink-0">Due</span>
          <input className="input w-full" type="date" name="dueOn" defaultValue={today} required aria-label="Due on" />
        </label>
        <select className="input" name="split" defaultValue="2" aria-label="Who pays">
          <option value="1">Just me</option>
          <option value="2">Split 2 ways</option>
          <option value="3">Split 3 ways</option>
          <option value="4">Split 4 ways</option>
        </select>
        <select className="input" name="covers" defaultValue="1" aria-label="Months of usage it covers">
          <option value="1">Covers 1 month</option>
          <option value="2">Covers 2 months</option>
          <option value="3">Covers 3 months</option>
        </select>
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" name="autopay" className="size-5" />
          <span>Autopay pays this</span>
        </label>
        <SubmitButton pendingText="Adding…">Add bill</SubmitButton>
      </form>
      {bills.length ? (
        <ul className="mt-3 divide-y divide-[var(--hair)] border-t-2 border-dashed border-[var(--hair)]">
          {bills.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span className="min-w-0">
                {b.name} <span className="num">{$(b.amount)}</span>{" "}
                <span className="text-xs text-ink-2">
                  due {prettyDate(b.dueOn)} · {b.paid ? `paid ${prettyDate(b.paid.date)}` : "not paid yet"}
                  {b.autopay ? " · autopay" : ""}
                  {(b.covers ?? 1) > 1 ? ` · covers ${b.covers} months` : ""}
                </span>
              </span>
              <form action={removeBill}>
                <input type="hidden" name="id" value={b.id} />
                <SubmitButton className="btn press text-xs" pendingText="…">
                  Remove
                </SubmitButton>
              </form>
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}
