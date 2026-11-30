import type { Txn } from "@/lib/types";
import { weekLine, weeklyIncome, type Aim } from "@/lib/analytics/accountability";
import { WeekCard } from "./charts";
import { AimForm } from "./client";

/** This Mon–Sun against your line. The same sentence Home shows, with the way to change the line. */
export function ThisWeek({ txns, today, aim }: { txns: Txn[]; today: string; aim: Aim | null }) {
  const week = weekLine(txns, today, aim, "current");
  return (
    <div id="week" className="scroll-mt-4">
      <WeekCard week={week} aim={aim} form={<AimForm incomeWeek={weeklyIncome(txns, today)} aim={aim} />} />
    </div>
  );
}
