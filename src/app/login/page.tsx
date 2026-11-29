"use client";

import { useActionState } from "react";
import { login } from "../actions";

export default function LoginPage() {
  const [error, action, pending] = useActionState(login, null);
  return (
    <form action={action} className="card mx-auto mt-16 max-w-sm space-y-3 p-6">
      <h1 className="text-lg font-semibold">pitwall</h1>
      <input className="input w-full" type="password" name="password" placeholder="Password" autoFocus required autoComplete="current-password" />
      {error ? <p className="text-sm text-bad">{error}</p> : null}
      <button className="btn btn-primary w-full justify-center" disabled={pending}>
        {pending ? "Checking…" : "Log in"}
      </button>
    </form>
  );
}
