import type { DayMark } from "@/lib/analytics/accountability";
import { prettyDate } from "@/lib/dates";
import { usd } from "@/lib/money";
import { Tally3D } from "./Tally3D";

export type Mood = "rest" | "calm" | "steady" | "alert";

/** Same thresholds as the Home sentence, so the face and the words always agree. */
export function moodFor(total: number, usual: number): Mood {
  if (total <= 0) return "rest";
  if (usual <= 0) return "steady";
  const r = total / usual;
  return r < 0.75 ? "calm" : r > 1.25 ? "alert" : "steady";
}

/** Crest bar heights for the last 3 days relative to your usual. */
export function crestFor(days: { total: number }[], usual: number): [number, number, number] {
  const last = days.slice(-3);
  const h = (t: number) => (usual > 0 ? Math.min(14, Math.max(4, Math.round(4 + (5 * t) / usual))) : 6);
  return [h(last[0]?.total ?? 0), h(last[1]?.total ?? 0), h(last[2]?.total ?? 0)];
}

const MOUTH = { rest: "M44 65Q48 68 52 65", calm: "M41 64Q48 71 55 64", steady: "M42 66Q48 69 54 66" } as const;
const BODY = "M14 84V46C14 28 28 20 48 20C68 20 82 28 82 46V84Q82 88 78 88H18Q14 88 14 84Z";

/**
 * Tally: the logo come alive. A sun-yellow dome whose crest is a real 3-day chart.
 * It never frowns or cries; "alert" means "oh, noticed".
 */
export function Tally({ mood, crest, size = 72, cheer = false }: { mood: Mood; crest: [number, number, number]; size?: number; cheer?: boolean }) {
  const [a, b, c] = crest;
  const r = mood === "alert" ? 3.8 : 3.2;
  const i = (n: number) => ({ "--i": n }) as React.CSSProperties;
  return (
    <svg className={`tally tally-${mood}${cheer ? " tally-cheer" : ""}`} width={size} height={size} viewBox="0 0 96 96" aria-hidden>
      <path d={BODY} transform="translate(3 3)" fill="var(--ink)" />
      <g className="tally-body">
        <g className="tally-crest" stroke="var(--ink)" strokeWidth="2">
          <rect x="34" y={24 - a} width="7" height={a + 6} rx="2.5" fill="var(--ink)" style={i(0)} />
          <rect x="44.5" y={22 - b} width="7" height={b + 6} rx="2.5" fill="var(--ink)" style={i(1)} />
          <rect x="55" y={24 - c} width="7" height={c + 6} rx="2.5" fill="var(--bar)" style={i(2)} />
        </g>
        <path d={BODY} fill="var(--sun)" stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" />
        {mood === "calm" ? (
          <g fill="var(--serious)" opacity=".4">
            <ellipse cx="29" cy="62" rx="4.5" ry="3" />
            <ellipse cx="67" cy="62" rx="4.5" ry="3" />
          </g>
        ) : null}
        {mood === "alert" ? (
          <g fill="none" stroke="var(--ink)" strokeWidth="2.2" strokeLinecap="round">
            <path d="M32 46Q36 43 40 46" />
            <path d="M56 46Q60 43 64 46" />
          </g>
        ) : null}
        {mood === "rest" ? (
          <g fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinecap="round">
            <path d="M32 54Q36 57 40 54" />
            <path d="M56 54Q60 57 64 54" />
          </g>
        ) : (
          <g className="tally-eyes" fill="var(--ink)">
            <circle cx="36" cy="54" r={r} />
            <circle cx="60" cy="54" r={r} />
          </g>
        )}
        {mood === "alert" ? (
          <ellipse cx="48" cy="67" rx="3.5" ry="4" fill="var(--ink)" />
        ) : (
          <path d={MOUTH[mood]} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinecap="round" />
        )}
      </g>
    </svg>
  );
}

/** Seven dots for the last 7 finished days. Filled = about your usual or under (usual × 1.25). */
export function WeekDots({ marks }: { marks: DayMark[] }) {
  return (
    <span className="flex items-center gap-1.5" role="img" aria-label={`${marks.filter((m) => m.under).length} of ${marks.length} days about your usual or under`}>
      {marks.map((m, n) => (
        <span
          key={m.date}
          title={`${prettyDate(m.date)}: ${usd(m.total)}`}
          className={`dot-pop inline-block h-3.5 w-3.5 rounded-full border-2 border-ink ${m.under ? "bg-bar" : "bg-surface"}`}
          style={{ "--i": n } as React.CSSProperties}
        />
      ))}
    </span>
  );
}

export function TallyRow({ greeting, mood, crest, marks, line, cheer }: { greeting: string; mood: Mood; crest: [number, number, number]; marks: DayMark[]; line: string; cheer?: boolean }) {
  return (
    <div className="rise flex items-center gap-3" style={{ "--i": 0 } as React.CSSProperties}>
      <Tally3D mood={mood} crest={crest} size={112} cheer={cheer}>
        <Tally mood={mood} crest={crest} cheer={cheer} size={84} />
      </Tally3D>
      <div className="min-w-0">
        <div className="display text-lg font-semibold">{greeting}</div>
        {marks.length ? <WeekDots marks={marks} /> : null}
        <p className="mt-1 text-sm text-ink-2">{line}</p>
      </div>
    </div>
  );
}
