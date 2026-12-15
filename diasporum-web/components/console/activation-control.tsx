"use client";

import { useActionState, useState } from "react";
import { setCorridorActiveAction } from "@/app/admin-console/(dashboard)/payment-corridors/actions";
import { setRouteActiveAction } from "@/app/admin-console/(dashboard)/payment-routes/actions";
import type { FinanceState } from "@/lib/shop-finance/state";
import type { RouteKind } from "@/lib/payment-routes/types";
import { REASON_MAX } from "@/lib/payment-routes/validate";
import { BTN_DANGER, BTN_GHOST, BTN_PRIMARY, FIELD, FormMessage } from "./finance-ui";

type Target = { type: "route"; kind: RouteKind } | { type: "corridor" };

/**
 * Activate / deactivate button that first spells out the impact ("buyers in X paying in Y will
 * be charged through Z"). Deactivating a route also asks for a reason (shown to other admins,
 * audited). The backend refuses an activation that breaks a rule and the message is shown here.
 */
export function ActivationControl({
  target,
  id,
  isActive,
  impact,
}: {
  target: Target;
  id: string;
  isActive: boolean;
  /** Sentence describing what switching the item to the opposite state does. */
  impact: string;
}) {
  const [open, setOpen] = useState(false);
  const action = target.type === "route" ? setRouteActiveAction : setCorridorActiveAction;
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(action, {});
  const activate = !isActive;
  const label = activate ? "Activate" : "Deactivate";

  return (
    <div className="space-y-3">
      <button type="button" className={activate ? BTN_PRIMARY : BTN_GHOST} aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
      </button>
      {open && (
        <form action={formAction} className="space-y-3 rounded-xl border border-line bg-slate-50 p-4">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="active" value={String(activate)} />
          {target.type === "route" && <input type="hidden" name="kind" value={target.kind} />}
          <p className="text-sm font-medium text-ink">{label} this {target.type}?</p>
          <p className="text-sm text-ink-soft">{impact}</p>
          {target.type === "route" && !activate && (
            <label className="block">
              <span className="text-xs font-medium text-ink-soft">Reason (shown to other admins)</span>
              <input name="reason" required minLength={3} maxLength={REASON_MAX} className={`${FIELD} mt-1 block w-full`} />
            </label>
          )}
          <FormMessage state={state} />
          <div className="flex gap-2">
            <button type="submit" disabled={pending || Boolean(state.done)} className={activate ? BTN_PRIMARY : BTN_DANGER}>
              {pending ? "Saving…" : `Confirm ${label.toLowerCase()}`}
            </button>
            <button type="button" className={BTN_GHOST} onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
