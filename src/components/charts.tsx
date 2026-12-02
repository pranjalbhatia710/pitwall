import Link from "next/link";
import { notCountedLine, displayName, effectiveCategory, label, usd, whyNotCounted } from "@/lib/money";
import type { Txn } from "@/lib/types";
import type { Aim, WeekLine } from "@/lib/analytics/accountability";
import { prettyDate } from "@/lib/dates";

/** Horizontal bars, one hue (magnitude). Names and values in ink; the bar carries the size. */
export function CategoryBars({
  rows,
  total,
  hrefFor,
  selected,
}: {
  rows: { category: string; total: number; count: number; prev?: number }[];
  total: number;
  /** Make each row a link (e.g. to that category's charges). */
  hrefFor?: (category: string) => string;
  selected?: string;
}) {
  if (!rows.length) return <Empty>No spending yet.</Empty>;
  const max = Math.max(1, ...rows.map((r) => r.total));
  // Shares are of what went out; money paid back to you is shown once at the end so the rows add up to the total.
  const gross = rows.reduce((s, r) => s + r.total, 0);
  // From the rounded rows, so what you read adds up exactly to the rounded total.
  const back = rows.reduce((s, r) => s + Math.round(r.total), 0) - Math.round(total);
  const pct = (n: number) => (gross > 0 ? Math.round((n / gross) * 100) : 0);
  return (
    <div>
      <ul className="space-y-3">
        {rows.map((r) => {
          const body = (
            <>
              <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                <span className="font-semibold">{label(r.category)}</span>
                <span className="num flex items-center gap-2">
                  {usd(r.total, { cents: false })}
                  {r.prev !== undefined ? <DeltaChip now={r.total} before={r.prev} /> : <span className="text-ink-2">· {pct(r.total)}%</span>}
                </span>
              </div>
              <div className="track">
                <div className="bg-bar grow-x" style={{ width: `${r.total > 0 ? Math.max(3, (r.total / max) * 100) : 0}%` }} />
              </div>
            </>
          );
          return (
            <li key={r.category} title={`${label(r.category)}: ${usd(r.total)} · ${r.count} charges · ${pct(r.total)}%`}>
              {hrefFor ? (
                <Link href={hrefFor(r.category)} className={`press block rounded-lg ${selected === r.category ? "outline outline-2 outline-offset-4 outline-[var(--accent)]" : ""}`}>
                  {body}
                </Link>
              ) : (
                body
              )}
            </li>
          );
        })}
      </ul>
      {back >= 1 ? (
        <div className="mt-4 flex items-baseline justify-between border-t-2 border-dashed border-[var(--hair)] pt-3 text-sm">
          <span className="text-ink-2">Friends paid you back</span>
          <span className="num text-good-text">{usd(back, { cents: false })}</span>
        </div>
      ) : null}
    </div>
  );
}

/** Daily spend columns with a hover tooltip per day and a dashed "usual day" line. */
export function DailyBars({ days, usual }: { days: { date: string; total: number }[]; usual?: number }) {
  const max = Math.max(1, ...days.map((d) => d.total), usual ?? 0);
  const H = 120;
  return (
    <div>
      <div className="relative flex items-end gap-[3px] border-b-2 border-ink" style={{ height: H }}>
        {usual ? (
          <div className="usual-line pointer-events-none absolute inset-x-0 z-10 border-t-2 border-dashed border-ink-2/60" style={{ bottom: (usual / max) * H }} />
        ) : null}
        {days.map((d, i) => (
          <div key={d.date} className="group relative flex h-full flex-1 items-end" title={`${prettyDate(d.date)}: ${usd(d.total)}`}>
            {d.total > 0 ? (
              <div
                className="bar-grow w-full rounded-t-[5px] border-[1.5px] border-b-0 border-ink bg-bar group-hover:bg-sun"
                style={{ height: Math.max(4, (d.total / max) * H), "--i": i } as React.CSSProperties}
              />
            ) : null}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] font-semibold text-ink-2">
        <span>{prettyDate(days[0].date)}</span>
        {usual ? (
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-4 border-t-2 border-dashed border-ink-2/60" /> your usual day, {usd(usual, { cents: false })}
          </span>
        ) : null}
        <span>today</span>
      </div>
    </div>
  );
}

export function Stat({ label: l, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="card p-4">
      <div className="text-xs font-bold uppercase tracking-wide text-ink-2">{l}</div>
      <div className="display num mt-1 text-3xl font-semibold">{value}</div>
      {sub ? <div className="mt-1 text-xs text-ink-2">{sub}</div> : null}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="py-6 text-center text-sm text-ink-2">{children}</div>;
}

export function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="display text-lg font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Merchant logo from Plaid when available, otherwise a letter in a circle. */
export function Avatar({ name, src }: { name: string; src?: string | null }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className="h-8 w-8 shrink-0 rounded-full border-2 border-ink bg-surface object-cover" loading="lazy" />;
  }
  return (
    <span aria-hidden className="display flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-page text-sm font-semibold">
      {name.replace(/[^A-Za-z0-9]/g, "").charAt(0).toUpperCase() || "•"}
    </span>
  );
}

/** Change vs the comparison period as a small chip. Up isn't "bad": the arrow and words carry it, not alarm colors. */
export function DeltaChip({ now, before }: { now: number; before: number }) {
  if (before <= 0 && now <= 0) return null;
  const base = "rounded-full border-2 border-ink px-1.5 text-[11px] font-bold leading-4";
  if (before <= 0) return <span className={`${base} bg-surface`}>new</span>;
  const pct = Math.round(((now - before) / before) * 100);
  if (Math.abs(pct) < 5) return <span className={`${base} bg-surface`}>same</span>;
  return <span className={`${base} ${pct > 0 ? "bg-peach" : "bg-mint"}`}>{pct > 0 ? "↑" : "↓"} {Math.abs(pct)}%</span>;
}

/** Every page opens the same way: one sentence that answers the page's question, then a quiet sub-line. */
export function PageTitle({ children, sub, back }: { children: React.ReactNode; sub?: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="mb-1">
      {back ? (
        <Link href={back.href} className="press -ml-1 mb-1 inline-flex min-h-11 items-center px-1 text-sm font-semibold text-ink-2 hover:text-ink">
          <span aria-hidden className="mr-1">‹</span>
          {back.label}
        </Link>
      ) : null}
      <h1 className="display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">{children}</h1>
      {sub ? <p className="mt-1.5 text-sm text-ink-2">{sub}</p> : null}
    </header>
  );
}

/** The one line that says what "spent" leaves out. */
export function NotCounted() {
  return <p className="text-xs text-ink-2">{notCountedLine()}</p>;
}

/** One charge: logo, name, a quiet tag line, amount. Not-counted charges are dimmed and say why. */
export function ChargeLine({ t }: { t: Txn }) {
  const why = whyNotCounted(t);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3 text-sm">
      <Avatar name={displayName(t)} src={t.logoUrl} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{t.note || displayName(t)}</span>
        <span className="block truncate text-xs text-ink-2">
          {t.note ? `${displayName(t)} · ` : ""}
          {label(effectiveCategory(t))}
          {t.pending ? " · pending" : ""}
          {t.refunded ? (t.amount > 0 ? " · refunded" : " · refund") : ""}
          {why ? ` · not counted · ${why}` : ""}
        </span>
      </span>
      <span className={`num shrink-0 text-right font-semibold ${t.amount < 0 ? "text-good-text" : why ? "text-ink-2" : ""}`}>
        {t.amount < 0 ? "+" : ""}
        {usd(Math.abs(t.amount), { cents: true })}
      </span>
    </span>
  );
}

/** Outlined placeholders at roughly the real heights, so nothing jumps when data lands. */
export function HomeSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading">
      <div className="h-20 w-2/3 rounded-2xl border-2 border-dashed border-[var(--hair)]" />
      <div className="h-10 w-full rounded-2xl border-2 border-dashed border-[var(--hair)]" />
      <div className="grid grid-cols-3 gap-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-24 rounded-2xl border-2 border-dashed border-[var(--hair)]" />
        ))}
      </div>
      <div className="h-48 rounded-2xl border-2 border-dashed border-[var(--hair)]" />
    </div>
  );
}

/** This week's aim: progress against a limit you set, with a tick for how far through the week you are. No "money left". */
/**
 * The week line on Spending: what you've spent this Mon–Sun against your line.
 * The line is what comes in each week, unless you set your own. Past it means savings paid for the rest.
 */
export function WeekCard({ week, aim, form }: { week: WeekLine; aim: Aim | null; form: React.ReactNode }) {
  const $ = (n: number) => usd(n, { cents: false });
  if (week.kind === "none") {
    return (
      <Section title="This week">
        <p className="text-sm">
          {$(week.spent)} so far. Once a few paychecks come in, this shows a line to stay under.
        </p>
        <div className="mt-3">{form}</div>
      </Section>
    );
  }
  const pct = week.line > 0 ? Math.min(1, week.spent / week.line) : 1;
  const words =
    week.over > 0
      ? `Past your line by ${$(week.over)}. That's from savings.`
      : week.kind === "aim"
        ? "Under your line."
        : week.kind === "income"
          ? `Under your line. About ${$(week.line)} comes in a week. That's your line unless you set your own.`
          : `Under your line: about what a usual week costs.`;
  return (
    <Section title="This week">
      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
        <span className="font-semibold">{week.kind === "aim" ? "Your own line" : week.kind === "income" ? "What comes in" : "A usual week"}</span>
        <span className="num">
          <b>{$(week.spent)}</b> of {$(week.line)}
        </span>
      </div>
      <div className="relative">
        <div className="track">
          <div className="bg-bar grow-x" style={{ width: `${Math.max(week.spent > 0 ? 3 : 0, pct * 100)}%` }} />
        </div>
        <span aria-hidden className="absolute -top-1 -bottom-1 w-0.5 rounded bg-ink" style={{ left: `min(${(week.day / 7) * 100}%, calc(100% - 2px))` }} title="How far through the week" />
      </div>
      <p className="mt-2 text-sm">{words}</p>
      {aim?.planIf && aim.planThen ? (
        <p className="mt-1 text-sm text-ink-2">
          Your plan: if {aim.planIf}, then {aim.planThen}.
        </p>
      ) : null}
      <div className="mt-3">{form}</div>
    </Section>
  );
}

/** Three numbers side by side: one card with dividers on a phone, three cards on wider screens. Each renders once. */
export function StatStrip({ items }: { items: { label: string; value: React.ReactNode; sub?: React.ReactNode }[] }) {
  return (
    <div className="card grid grid-cols-3 divide-x-2 divide-[var(--hair)] sm:gap-3 sm:divide-x-0 sm:rounded-none sm:border-0 sm:bg-transparent sm:shadow-none">
      {items.map((i) => (
        <div key={i.label} className="min-w-0 px-3 py-3 sm:rounded-2xl sm:border-2 sm:border-ink sm:bg-surface sm:p-4 sm:shadow-[3px_3px_0_var(--ink)]">
          <div className="truncate text-[10px] font-bold uppercase tracking-wide text-ink-2 sm:text-xs">{i.label}</div>
          <div className="display num mt-0.5 text-[22px] font-semibold leading-tight sm:mt-1 sm:text-3xl">{i.value}</div>
          {i.sub ? <div className="mt-0.5 text-[11px] leading-snug text-ink-2 sm:mt-1 sm:text-xs">{i.sub}</div> : null}
        </div>
      ))}
    </div>
  );
}

/**
 * This period as a running total against the one before, day by day (the Copilot pattern):
 * one glance says whether you're ahead or behind. One axis, two lines, labels at the ends.
 */
export function PaceChart({ now, before, nowLabel, beforeLabel }: { now: number[]; before: number[]; nowLabel: string; beforeLabel: string }) {
  const W = 320;
  const H = 120;
  const n = Math.max(now.length, before.length, 2);
  const max = Math.max(1, ...now, ...before);
  const x = (i: number) => (i / (n - 1)) * (W - 8) + 4;
  const y = (v: number) => H - 6 - (v / max) * (H - 18);
  const path = (vs: number[]) => vs.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const last = now.length - 1;
  const atSameDay = before[Math.min(last, before.length - 1)] ?? 0;
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${nowLabel}: ${usd(now[last] ?? 0, { cents: false })}. ${beforeLabel} by the same day: ${usd(atSameDay, { cents: false })}.`}>
        <line x1="4" x2={W - 4} y1={H - 6} y2={H - 6} stroke="var(--ink)" strokeWidth="2" />
        {before.length > 1 ? <path d={path(before)} fill="none" stroke="var(--ink-2)" strokeWidth="2" strokeDasharray="4 4" strokeLinecap="round" opacity=".7" /> : null}
        {now.length > 1 ? <path className="draw-in" d={path(now)} fill="none" stroke="var(--bar)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" pathLength={1} /> : null}
        {last >= 0 ? <circle cx={x(last)} cy={y(now[last] ?? 0)} r="5" fill="var(--bar)" stroke="var(--ink)" strokeWidth="2" /> : null}
      </svg>
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-2">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-[3px] w-4 rounded bg-bar" /> {nowLabel}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 border-t-2 border-dashed border-ink-2" /> {beforeLabel}
        </span>
      </figcaption>
    </figure>
  );
}

/** Everything that went out: one total, then your school, rent and utilities, and everything else. Misc opens to its list. */
export function OutflowCard({ title, o, school }: { title: string; o: import("@/lib/analytics/outflow").Outflow; school: string }) {
  const $ = (n: number) => usd(n, { cents: false });
  const c = (n: number) => usd(n, { cents: true });
  const row = (name: string, value: number) => (
    <div className="flex justify-between gap-3 py-1.5 text-sm">
      <span className="font-semibold">{name}</span>
      <span className="num">{$(value)}</span>
    </div>
  );
  return (
    <section className="card p-5">
      <div className="text-xs font-bold text-ink-2">{title}</div>
      <div className="display num mt-1 text-3xl font-semibold">{$(o.total)}</div>
      <div className="mb-2 text-xs text-ink-2">total out</div>
      <div className="divide-y divide-[var(--hair)] border-t-2 border-dashed border-[var(--hair)]">
        {row(school === "school" ? "Tuition and school" : school, o.school)}
        {row("Rent and utilities", o.rent)}
        <div className="py-1.5">
          <div className="flex justify-between gap-3 text-sm">
            <span className="font-semibold">Everything else</span>
            <span className="num">{$(o.other)}</span>
          </div>
          <div className="mt-1 space-y-0.5 pl-3 text-sm text-ink-2">
            <div className="flex justify-between gap-3">
              <span>Travel</span>
              <span className="num">{$(o.travel)}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span>Food</span>
              <span className="num">{$(o.food)}</span>
            </div>
            {o.yearly ? (
              <div className="flex justify-between gap-3">
                <span>Yearly bills</span>
                <span className="num">{$(o.yearly)}</span>
              </div>
            ) : null}
            <details className="group">
              <summary className="press flex min-h-9 cursor-pointer list-none items-center justify-between gap-3">
                <span>
                  Misc <span aria-hidden className="inline-block transition-transform group-open:rotate-90">›</span>
                </span>
                <span className="num">{$(o.misc)}</span>
              </summary>
              <ul className="mt-1 mb-2 space-y-2 border-l-2 border-[var(--hair)] pl-3">
                {o.miscByCategory.map((cat) => (
                  <li key={cat.category}>
                    <details className="group/cat">
                      <summary className="press flex cursor-pointer list-none justify-between gap-3 font-semibold text-ink">
                        <span>
                          {cat.category} <span aria-hidden className="inline-block transition-transform group-open/cat:rotate-90">›</span>
                        </span>
                        <span className="num">{$(cat.total)}</span>
                      </summary>
                      <ul className="mt-1 space-y-0.5 text-xs">
                        {cat.places.map((p) => (
                          <li key={p.name} className="flex justify-between gap-3">
                            <span className="min-w-0">
                              {p.name}
                              {p.count > 1 ? ` · ${p.count}×` : ""}
                            </span>
                            <span className="num shrink-0">{c(p.total)}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                ))}
              </ul>
            </details>
          </div>
        </div>
      </div>
    </section>
  );
}
