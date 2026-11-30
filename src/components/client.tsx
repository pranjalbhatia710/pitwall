"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { usePlaidLink, type PlaidLinkOnSuccessMetadata } from "react-plaid-link";
import { saveWeeklyAim, sendTestDigest } from "@/app/actions";

const TOKEN_KEY = "pitwall_link_token";

async function exchange(publicToken: string, meta: PlaidLinkOnSuccessMetadata) {
  const res = await fetch("/api/plaid/exchange", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      publicToken,
      institution: { id: meta.institution?.institution_id, name: meta.institution?.name },
    }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Could not connect bank");
}

/** Opens Plaid Link. You type your bank login into Plaid's window; pitwall only receives a token. */
export function ConnectBank({ itemId, label = "Connect a bank" }: { itemId?: string; label?: string }) {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSuccess = useCallback(
    async (publicToken: string | null, meta: PlaidLinkOnSuccessMetadata) => {
      localStorage.removeItem(TOKEN_KEY);
      setBusy(false);
      if (itemId) {
        setStatus("Reconnected. Syncing…");
        router.refresh();
        return;
      }
      if (!publicToken) return setStatus("Plaid didn't return a token. Try again.");
      setStatus(`Connecting ${meta.institution?.name ?? "bank"}…`);
      try {
        await exchange(publicToken, meta);
        setStatus("Connected. Transactions can take a few minutes to appear the first time.");
        router.refresh();
      } catch (e) {
        setStatus(e instanceof Error ? e.message : "Something went wrong");
      }
    },
    [itemId, router],
  );

  const { open, ready } = usePlaidLink({ token, onSuccess, onExit: () => setBusy(false) });

  useEffect(() => {
    if (token && ready) open();
  }, [token, ready, open]);

  async function start() {
    setBusy(true);
    setStatus(null);
    const res = await fetch("/api/plaid/link-token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(itemId ? { itemId } : {}),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setBusy(false);
      setStatus(body.error || "Could not start Plaid");
      return;
    }
    localStorage.setItem(TOKEN_KEY, body.linkToken);
    setToken(body.linkToken);
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button className={itemId ? "btn" : "btn btn-primary"} onClick={start} disabled={busy}>
        {busy ? "Plaid is open…" : label}
      </button>
      {status ? <span className="text-xs text-ink-2">{status}</span> : null}
    </div>
  );
}

/** Finishes bank logins that bounce through the bank's own site (OAuth, e.g. Chase on mobile). */
export function OAuthResume() {
  const router = useRouter();
  // Read once on mount; this page only renders in the browser after a bank redirect.
  const [token] = useState<string | null>(() => (typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY)));
  const [msg, setMsg] = useState("Finishing your bank connection…");
  const { open, ready } = usePlaidLink({
    token,
    receivedRedirectUri: typeof window !== "undefined" ? window.location.href : undefined,
    onSuccess: async (publicToken, meta) => {
      localStorage.removeItem(TOKEN_KEY);
      if (!publicToken) return setMsg("Plaid didn't return a token. Try again from Banks.");
      try {
        await exchange(publicToken, meta);
        router.replace("/accounts");
      } catch (e) {
        setMsg(e instanceof Error ? e.message : "Something went wrong");
      }
    },
    onExit: () => router.replace("/accounts"),
  });
  useEffect(() => {
    if (token && ready) open();
  }, [token, ready, open]);
  return (
    <p className="text-sm text-ink-2" suppressHydrationWarning>
      {token ? msg : "No bank connection in progress."}
    </p>
  );
}

export function SubmitButton({ children, pendingText, className = "btn" }: { children: React.ReactNode; pendingText?: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} disabled={pending}>
      {pending ? pendingText ?? "Working…" : children}
    </button>
  );
}

export function TestDigestButton() {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col items-start gap-1">
      <button className="btn" disabled={pending} onClick={() => start(async () => setMsg(await sendTestDigest()))}>
        {pending ? "Sending…" : "Send today's email now"}
      </button>
      {msg ? <span className="text-xs text-ink-2">{msg}</span> : null}
    </div>
  );
}

const IF_PRESETS = ["I'm about to order food", "I open Amazon", "it's after midnight", "I'm out with friends"];
const THEN_PRESETS = ["I'll cook what's here first", "I'll leave it in the cart until tomorrow", "I'll wait 10 minutes", "I'll pick a number before I go"];

/** Set this week's aim: one limit, plus an optional if-then plan. */
export function AimForm({
  suggestions,
  defaults,
  open = false,
  label: buttonLabel = "Set an aim",
  incomeWeek = 0,
}: {
  suggestions: { category: string | null; label: string; amount: number }[];
  defaults?: { category: string | null; amount: number; planIf: string | null; planThen: string | null };
  open?: boolean;
  label?: string;
  incomeWeek?: number;
}) {
  const [cat, setCat] = useState<string>(defaults?.category ?? suggestions[0]?.category ?? "");
  const usual = suggestions.find((s) => (s.category ?? "") === cat)?.amount ?? 0;
  return (
    <details open={open} className="group">
      <summary className="btn press list-none text-xs">{buttonLabel}</summary>
      <form action={saveWeeklyAim} className="mt-3 space-y-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span>This week I&apos;ll keep</span>
          <select className="input" name="category" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="What">
            {suggestions.map((s) => (
              <option key={s.category ?? "all"} value={s.category ?? ""}>
                {s.label}
              </option>
            ))}
          </select>
          <span>under</span>
          <input
            key={cat}
            className="input w-24"
            name="amount"
            type="number"
            min="1"
            max="100000"
            step="1"
            required
            defaultValue={defaults && (defaults.category ?? "") === cat ? defaults.amount : usual || undefined}
            placeholder="60"
            aria-label="Amount in dollars"
          />
        </div>
        {usual || incomeWeek ? (
          <p className="text-xs text-ink-2">
            {usual ? `A typical week: $${usual}.` : ""} {incomeWeek ? `What comes in: about $${incomeWeek} a week.` : ""}
          </p>
        ) : null}
        <div className="grid gap-2 sm:grid-cols-[auto_1fr_auto_1fr] sm:items-center">
          <span>If</span>
          <input className="input w-full" name="planIf" list="aim-if" maxLength={80} defaultValue={defaults?.planIf ?? ""} placeholder="I'm about to order food" aria-label="If" />
          <span>then</span>
          <input className="input w-full" name="planThen" list="aim-then" maxLength={80} defaultValue={defaults?.planThen ?? ""} placeholder="I'll cook what's here first" aria-label="Then" />
        </div>
        <datalist id="aim-if">{IF_PRESETS.map((p) => <option key={p} value={p} />)}</datalist>
        <datalist id="aim-then">{THEN_PRESETS.map((p) => <option key={p} value={p} />)}</datalist>
        <p className="text-xs text-ink-2">Optional. One plan beats ten rules.</p>
        <SubmitButton pendingText="Saving…">Save</SubmitButton>
      </form>
    </details>
  );
}
