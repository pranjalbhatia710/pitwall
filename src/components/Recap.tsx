import Link from "next/link";
import type { DayMark } from "@/lib/analytics/accountability";
import { NOT_COUNTED_LINE } from "@/lib/money";
import { Tally, WeekDots, type Mood } from "./Tally";
import { Tally3D } from "./Tally3D";

/**
 * The whole Home page: Tally says the day's recap in one speech bubble.
 * One orchestrated moment: Tally lands, the bubble opens, each line follows. Nothing else moves.
 */
export function Recap({
  greeting,
  mood,
  crest,
  cheer,
  lines,
  marks,
  dotsLine,
  headsUp,
}: {
  greeting: string;
  mood: Mood;
  crest: [number, number, number];
  cheer?: boolean;
  lines: React.ReactNode[];
  marks: DayMark[];
  dotsLine: string;
  headsUp: { text: string; why?: string; href?: string; cta?: string } | null;
}) {
  const at = (i: number) => ({ "--i": i }) as React.CSSProperties;
  let n = 0;
  return (
    <section className="mx-auto flex max-w-md flex-col items-center pt-2 sm:pt-6" aria-label="Today's recap">
      <Tally3D mood={mood} crest={crest} size={168} cheer={cheer}>
        <Tally mood={mood} crest={crest} cheer={cheer} size={128} />
      </Tally3D>

      <div className="bubble recap-pop mt-3 w-full">
        <p className="recap-line display text-lg font-semibold" style={at(n++)}>
          {greeting}
        </p>
        {lines.map((l, i) => (
          <p key={i} className={`recap-line ${i === 0 ? "display mt-1 text-[1.65rem] font-semibold leading-[1.15]" : "mt-3 text-[1.05rem] leading-snug"}`} style={at(n++)}>
            {l}
          </p>
        ))}
        {marks.length ? (
          <div className="recap-line mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5" style={at(n++)}>
            <WeekDots marks={marks} />
            <span className="text-sm text-ink-2">{dotsLine}</span>
          </div>
        ) : (
          <p className="recap-line mt-4 text-sm text-ink-2" style={at(n++)}>
            {dotsLine}
          </p>
        )}
        {headsUp ? (
          <div className="recap-line mt-4 rounded-2xl border-2 border-ink bg-sun p-3.5" style={at(n++)}>
            <div className="text-xs font-bold text-ink-2">Your next move</div>
            <div className="display mt-0.5 text-lg font-semibold leading-snug">{headsUp.text}</div>
            {headsUp.why ? <p className="mt-1 text-sm">{headsUp.why}</p> : null}
            {headsUp.href ? (
              <Link href={headsUp.href} className="btn press mt-3 bg-surface text-sm">
                {headsUp.cta ?? "Open"}
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>

      <p className="recap-line mt-4 text-center text-xs text-ink-2" style={at(n++)}>
        {NOT_COUNTED_LINE}{" "}
        <Link href="/transactions" className="font-semibold text-ink underline">
          See where it went
        </Link>
      </p>
    </section>
  );
}
