import { label, usd } from "@/lib/money";
import { prettyDate } from "@/lib/dates";

/** Horizontal bars, one hue (magnitude). Names and values in ink; the bar carries the size. */
export function CategoryBars({ rows, total }: { rows: { category: string; total: number; count: number }[]; total: number }) {
  if (!rows.length) return <Empty>No spending yet.</Empty>;
  const max = Math.max(...rows.map((r) => r.total));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.category} title={`${label(r.category)}: ${usd(r.total)} · ${r.count} purchases · ${Math.round((r.total / total) * 100)}%`}>
          <div className="mb-1 flex items-baseline justify-between text-sm">
            <span className="font-semibold">{label(r.category)}</span>
            <span className="num">
              {usd(r.total)} <span className="text-ink-2">· {Math.round((r.total / total) * 100)}%</span>
            </span>
          </div>
          <div className="track">
            <div className="bg-bar" style={{ width: `${Math.max(3, (r.total / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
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
          <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-dashed border-ink-2/60" style={{ bottom: (usual / max) * H }} />
        ) : null}
        {days.map((d) => (
          <div key={d.date} className="group relative flex h-full flex-1 items-end" title={`${prettyDate(d.date)}: ${usd(d.total)}`}>
            {d.total > 0 ? (
              <div
                className="w-full rounded-t-[5px] border-[1.5px] border-b-0 border-ink bg-bar group-hover:bg-sun"
                style={{ height: Math.max(4, (d.total / max) * H) }}
              />
            ) : null}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] font-semibold text-ink-2">
        <span>{prettyDate(days[0].date)}</span>
        {usual ? (
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-4 border-t-2 border-dashed border-ink-2/60" /> your usual day, {usd(usual)}
          </span>
        ) : null}
        <span>today</span>
      </div>
    </div>
  );
}

const STATE = {
  ok: { color: "var(--good)", text: "On track", icon: "✓" },
  warn: { color: "var(--warn)", text: "Getting close", icon: "!" },
  over: { color: "var(--serious)", text: "Past the limit", icon: "↑" },
} as const;

export function BudgetMeter({ category, spent, limit, projected, state }: { category: string; spent: number; limit: number; projected: number; state: keyof typeof STATE }) {
  const s = STATE[state];
  const pct = Math.min(100, (spent / limit) * 100);
  return (
    <div title={`${label(category)}: ${usd(spent)} of ${usd(limit)}, on pace for ${usd(projected)}`}>
      <div className="mb-1 flex items-baseline justify-between text-sm">
        <span className="font-semibold">{label(category)}</span>
        <span className="num">
          {usd(spent)} <span className="text-ink-2">of {usd(limit)}</span>
        </span>
      </div>
      <div className="track">
        <div style={{ width: `${Math.max(3, pct)}%`, background: s.color }} />
      </div>
      <div className="mt-1 flex justify-between text-xs text-ink-2">
        <span className="font-semibold">
          <span aria-hidden className="mr-1">{s.icon}</span>
          {s.text}
        </span>
        <span className="num">on pace for {usd(projected)}</span>
      </div>
    </div>
  );
}

export function Stat({ label: l, value, sub }: { label: string; value: string; sub?: React.ReactNode }) {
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
  return <span className={`${base} ${pct > 0 ? "bg-[#fde2d3]" : "bg-mint"}`}>{pct > 0 ? "↑" : "↓"} {Math.abs(pct)}%</span>;
}
