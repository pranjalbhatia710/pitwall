import { loadOverview } from "@/lib/overview";
import { buildDigest } from "@/lib/analytics/digest";
import { byCategory, spendingTxns } from "@/lib/analytics/spending";
import { aimStatus, suggestAim } from "@/lib/analytics/accountability";
import { weeklyIncome } from "@/lib/analytics/nextMove";
import { addDays, startOfWeek } from "@/lib/dates";
import { label } from "@/lib/money";
import { AimCard, WorthALook } from "./charts";
import { AimForm } from "./client";

/** The working part of the week: last 30 days, this week's aim, and what needs a look. Lives on Spending. */
export async function ThisWeek() {
  const { today, txns, accounts, budgets, subscriptions, setAsideTotal, extraCash, aims } = await loadOverview();
  const thisWeek = startOfWeek(today);
  const current = aims.find((a) => a.weekStart === thisWeek) ?? null;
  const previous = aims.find((a) => a.weekStart === addDays(thisWeek, -7)) ?? null;
  const status = current ? aimStatus(txns, current, today) : null;
  const lastStatus = previous ? aimStatus(txns, previous, today) : null;
  const d = buildDigest({ today, txns, accounts, budgets, subscriptions, setAsideTotal, extraCash, aim: status, lowBalance: process.env.LOW_BALANCE ? Number(process.env.LOW_BALANCE) : 100 });

  const top = byCategory(spendingTxns(txns, addDays(today, -30), today)).slice(0, 3);
  const suggestions = [
    { category: null as string | null, label: "Everything", amount: suggestAim(txns, today, null) },
    ...top.map((c) => ({ category: c.category as string | null, label: label(c.category), amount: suggestAim(txns, today, c.category) })),
  ];
  const carry = current ?? previous;
  if (carry?.category && !suggestions.some((s) => s.category === carry.category)) {
    suggestions.push({ category: carry.category, label: label(carry.category), amount: suggestAim(txns, today, carry.category) });
  }
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();

  return (
    <>
      <WorthALook items={d.data.worth} />
      <div id="aim" className="scroll-mt-4">
      <AimCard
        status={status}
        last={lastStatus}
        showLast={dow === 1 || dow === 2}
        form={
          <AimForm
            incomeWeek={weeklyIncome(txns, today)}
            suggestions={suggestions}
            defaults={carry ? { category: carry.category, amount: carry.amount, planIf: carry.planIf, planThen: carry.planThen } : undefined}
            label={current ? "Change" : "Set an aim"}
          />
        }
      />
      </div>
    </>
  );
}
