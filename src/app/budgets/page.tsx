import { Suspense } from "react";
import { connection } from "next/server";
import { requirePageSession } from "@/lib/auth";
import { loadOverview } from "@/lib/overview";
import { budgetStatuses, byCategory, spendingTxns } from "@/lib/analytics/spending";
import { addDays, startOfMonth } from "@/lib/dates";
import { SPENDING_CATEGORIES, label, round2, usd } from "@/lib/money";
import { BudgetMeter, Empty, PageTitle, Section } from "@/components/charts";
import { SubmitButton } from "@/components/client";
import { deleteBudget, saveBudget } from "../actions";

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-ink-2">Loading…</p>}>
      <Budgets />
    </Suspense>
  );
}

async function Budgets() {
  await connection();
  await requirePageSession();
  const { today, txns, budgets } = await loadOverview();
  const rows = budgetStatuses(txns, budgets, today);
  // Typical month per category = average of the last 3 full months, as a starting point.
  const start = startOfMonth(addDays(startOfMonth(today), -85));
  const end = addDays(startOfMonth(today), -1);
  const typical = new Map(byCategory(spendingTxns(txns, start, end)).map((c) => [c.category, round2(c.total / 3)]));

  return (
    <div className="space-y-5">
      <PageTitle sub="A monthly limit per category, shown as your pace.">
        {rows.length ? `${rows.filter((r) => r.state === "over").length} of ${rows.length} budgets past the limit.` : "No budgets yet."}
      </PageTitle>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_320px]">
      <Section title="This month">
        {rows.length ? (
          <div className="space-y-5">
            {rows.map((b) => (
              <div key={b.category} className="flex items-end gap-3">
                <div className="flex-1">
                  <BudgetMeter {...b} />
                </div>
                <form action={deleteBudget}>
                  <input type="hidden" name="category" value={b.category} />
                  <SubmitButton className="btn press text-xs">Remove</SubmitButton>
                </form>
              </div>
            ))}
          </div>
        ) : (
          <Empty>No budgets yet.</Empty>
        )}
      </Section>

      <Section title="Set a monthly budget">
        <form action={saveBudget} className="space-y-2">
          <select className="input w-full" name="category" required aria-label="Category">
            {SPENDING_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {label(c)}
                {typical.get(c) ? ` (usually ${usd(typical.get(c)!, { cents: false })}/mo)` : ""}
              </option>
            ))}
          </select>
          <input className="input w-full" name="limit" type="number" min="1" step="1" placeholder="Monthly limit, e.g. 250" required aria-label="Monthly limit" />
          <SubmitButton className="btn btn-primary w-full justify-center" pendingText="Saving…">
            Save budget
          </SubmitButton>
        </form>
      </Section>
      </div>
    </div>
  );
}
