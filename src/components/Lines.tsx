import { prettyDate } from "@/lib/dates";
import { usd } from "@/lib/money";
import type { Line } from "@/lib/analytics/semester";

const $ = (n: number) => usd(n, { cents: true });

/** One row per place. A place with several charges opens to show each one (open by default with `open`). */
export function Lines({ lines, empty, max = 8, countWord = "charge", open = false }: { lines: Line[]; empty: string; max?: number; countWord?: string; open?: boolean }) {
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

