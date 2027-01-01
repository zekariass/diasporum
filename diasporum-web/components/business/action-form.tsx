"use client";

import { useActionState, type ReactNode } from "react";
import { Notice, PRIMARY, SECONDARY } from "./ui";

export interface ActionState {
  error?: string;
}

export type FormAction = (state: ActionState, formData: FormData) => Promise<ActionState>;

/** A form around one Server Action: its fields, its button, and what went wrong if it didn't work. */
export function ActionForm({ action, label, busy, primary = false, children, className = "" }: {
  action: FormAction;
  label: string;
  /** Button text while the action runs. */
  busy: string;
  primary?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(action, {});
  return (
    <form action={formAction} className={`flex flex-col gap-3 ${className}`}>
      {children}
      {state.error && (
        <Notice tone="red" role="alert">{state.error}</Notice>
      )}
      <button type="submit" disabled={pending} className={`self-start ${primary ? PRIMARY : SECONDARY}`}>
        {pending ? busy : label}
      </button>
    </form>
  );
}
