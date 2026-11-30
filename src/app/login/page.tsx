"use client";

import { useActionState } from "react";
import { login } from "../actions";
import { Logo } from "@/components/Nav";

export default function LoginPage() {
  const [error, action, pending] = useActionState(login, null);
  return (
    <form action={action} className="card mx-auto mt-16 max-w-sm space-y-4 p-6">
      <div className="flex items-center gap-2">
        <Logo size={36} />
        <h1 className="display text-2xl font-semibold">pitwall</h1>
      </div>
      <p className="text-sm text-ink-2">What did I spend, and is that normal for me?</p>
      <input className="input w-full" type="password" name="password" placeholder="Password" autoFocus required autoComplete="current-password" aria-label="Password" />
      {error ? (
        <p className="text-sm font-semibold" role="alert">
          {error}
        </p>
      ) : null}
      <button className="btn btn-primary press w-full justify-center" disabled={pending}>
        {pending ? "Checking…" : "Log in"}
      </button>
    </form>
  );
}
