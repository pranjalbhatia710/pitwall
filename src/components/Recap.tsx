import Link from "next/link";
import type { NextMove } from "@/lib/analytics/nextMove";
import { Tally, type Mood } from "./Tally";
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
  move,
}: {
  greeting: string;
  mood: Mood;
  crest: [number, number, number];
  cheer?: boolean;
  lines: React.ReactNode[];
  move: NextMove;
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
        <div className={`recap-line mt-4 rounded-2xl border-2 border-ink p-3.5 ${move.href ? "bg-sun" : "bg-surface"}`} style={at(n++)}>
          <div className="text-xs font-bold text-ink-2">Your next move</div>
          <div className="display mt-0.5 text-lg font-semibold leading-snug">{move.text}</div>
          {move.why ? <p className="mt-1 text-sm">{move.why}</p> : null}
          {move.href ? (
            <Link href={move.href} className="btn press mt-3 bg-surface text-sm">
              {move.cta ?? "Open"}
            </Link>
          ) : null}
        </div>
      </div>

      <Link href="/transactions" className="recap-line press mt-4 text-sm font-semibold underline" style={at(n++)}>
        See where it went
      </Link>
    </section>
  );
}
