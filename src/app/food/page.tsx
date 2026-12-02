import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { requirePageSession } from "@/lib/auth";
import { loadOverview } from "@/lib/overview";
import { prettyDate } from "@/lib/dates";
import { schoolName, usd } from "@/lib/money";
import { recentTerms } from "@/lib/analytics/semester";
import { food } from "@/lib/analytics/food";
import { HomeSkeleton, PageTitle, Section } from "@/components/charts";
import { Lines } from "@/components/Lines";

export const metadata = { title: "Food · pitwall" };

type SP = Promise<{ term?: string }>;

export default function FoodPage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <Food searchParams={searchParams} />
    </Suspense>
  );
}

const whole = (n: number) => usd(n, { cents: false });

async function Food({ searchParams }: { searchParams: SP }) {
  await connection();
  await requirePageSession();
  const sp = await searchParams;
  const o = await loadOverview();
  const terms = recentTerms(o.today, 3);
  const term = terms.find((t) => t.key === sp.term) ?? terms[0];
  const current = term.key === terms[0].key;
  const f = food(o.txns, term, o.today);
  const top = Math.max(1, ...f.weeks.map((w) => w.total));
  const school = schoolName();

  return (
    <div className="space-y-5">
      <PageTitle sub={`About ${whole(f.perWeek)} a week. Friends paying you back for food comes off. Dining dollars count under ${school}.`}>
        {`${whole(f.total)} on food ${current ? "this semester" : `in ${term.label}`}.`}
      </PageTitle>

      <nav className="segmented" aria-label="Semester">
        {terms.map((t) => (
          <Link key={t.key} href={`/food?term=${t.key}`} aria-current={t.key === term.key ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>

      <Section title="Each week">
        {f.weeks.length ? (
          <ul className="space-y-2">
            {f.weeks.map((w) => (
              <li key={w.start} className="text-sm">
                <div className="mb-1 flex justify-between gap-3">
                  <span className={w.current ? "font-bold" : ""}>{w.current ? "This week" : `Week of ${prettyDate(w.start)}`}</span>
                  <span className="num">{whole(w.total)}</span>
                </div>
                <div className="track">
                  <div className="bg-bar grow-x" style={{ width: `${Math.max(w.total > 0 ? 2 : 0, (Math.max(0, w.total) / top) * 100)}%` }} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-2">No food spending this semester yet.</p>
        )}
      </Section>

      <Section title="Where">
        <Lines lines={f.places} empty="No food spending this semester yet." max={15} countWord="visit" />
        <p className="mt-2 flex justify-between border-t-2 border-ink pt-2 text-sm font-bold">
          <span>Food this semester</span>
          <span className="num">{usd(f.total, { cents: true })}</span>
        </p>
      </Section>
    </div>
  );
}
