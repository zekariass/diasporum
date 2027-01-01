"use client";

import { useActionState } from "react";
import { signIn, type SignInState } from "@/app/business/actions";
import { INPUT, Notice, PRIMARY } from "./ui";

export function BusinessLoginForm({ next, expired }: { next: string; expired: boolean }) {
  const [state, formAction, pending] = useActionState<SignInState, FormData>(signIn, {});
  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      {state.error ? (
        <Notice tone="red" role="alert">{state.error}</Notice>
      ) : expired ? (
        <Notice tone="amber" role="status">Your session ended. Sign in again to continue.</Notice>
      ) : null}
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-soft">
        Email address
        <input name="email" type="email" autoComplete="username" required defaultValue={state.email ?? ""} className={INPUT} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-soft">
        Password
        <input name="password" type="password" autoComplete="current-password" required className={INPUT} />
      </label>
      <button type="submit" disabled={pending} className={PRIMARY}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
