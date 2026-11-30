import type { Txn } from "@/lib/types";
import { ChargeLine, Section } from "./charts";
import { SubmitButton } from "./client";
import { reviewCharges } from "@/app/actions";

/**
 * New charges since you last looked, one tap each. Tapping a card barely feels like paying;
 * seeing each charge again is what brings that back. Never a backlog: older charges start reviewed.
 */
export function ReviewQueue({ txns }: { txns: Txn[] }) {
  if (!txns.length) return null;
  const shown = txns.slice(0, 6);
  return (
    <Section
      title={`To review (${txns.length})`}
      action={
        <form action={reviewCharges}>
          {txns.slice(0, 200).map((t) => (
            <input key={t.id} type="hidden" name="txnId" value={t.id} />
          ))}
          <SubmitButton className="btn press text-xs" pendingText="…">
            All good
          </SubmitButton>
        </form>
      }
    >
      <ul className="divide-y divide-[var(--hair)]">
        {shown.map((t) => (
          <li key={t.id} className="flex items-center gap-3 py-2.5">
            <ChargeLine t={t} />
            <form action={reviewCharges}>
              <input type="hidden" name="txnId" value={t.id} />
              <SubmitButton className="btn press h-9 w-9 justify-center !px-0 text-base" pendingText="…">
                <span aria-label={`Looks right: ${t.note || t.name}`}>✓</span>
              </SubmitButton>
            </form>
          </li>
        ))}
      </ul>
      {txns.length > shown.length ? <p className="mt-2 text-xs text-ink-2">{txns.length - shown.length} more below in Every charge.</p> : null}
      <p className="mt-3 text-xs text-ink-2">Something off? Tap it in Every charge to add a note, change the category, or leave it out.</p>
    </Section>
  );
}
