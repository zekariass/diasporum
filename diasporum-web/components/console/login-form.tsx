"use client";

import { useActionState } from "react";
import { signIn, type SignInState } from "@/app/admin-console/actions";

const INPUT =
  "mt-1.5 block w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

export function LoginForm({ next, expired }: { next: string; expired: boolean }) {
  const [state, formAction, pending] = useActionState<SignInState, FormData>(signIn, {});

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="next" value={next} />

      {state.error ? (
        <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800 ring-1 ring-inset ring-rose-200">
          {state.error}
        </p>
      ) : expired ? (
        <p role="status" className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
          Your session ended. Sign in again to continue.
        </p>
      ) : null}

      <label className="block">
        <span className="text-sm font-medium text-ink-soft">Email address</span>
        <input
          name="email"
          type="email"
          autoComplete="username"
          required
          defaultValue={state.email ?? ""}
          className={INPUT}
          placeholder="you@diasporum.com"
        />
      </label>

      <label className="block">
        <span className="text-sm font-medium text-ink-soft">Password</span>
        <input name="password" type="password" autoComplete="current-password" required className={INPUT} />
      </label>

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-wait disabled:opacity-70"
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
