"use client";

import { useActionState, useState } from "react";
import { setNetworkFillAction } from "@/app/admin-console/(dashboard)/ads/actions";
import type { FinanceState } from "@/lib/shop-finance/state";
import { BTN_DANGER, BTN_GHOST, BTN_PRIMARY, FormMessage } from "./finance-ui";

/**
 * On/off switch for Google ads in feed slots that members' campaigns leave empty. Asks to
 * confirm first and spells out who is affected; the change applies on the next feed load.
 */
export function NetworkFillControl({ enabled }: { enabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(setNetworkFillAction, {});
  const turnOn = !enabled;
  const label = turnOn ? "Turn on" : "Turn off";

  return (
    <div className="space-y-3">
      <button type="button" className={turnOn ? BTN_PRIMARY : BTN_GHOST} aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
      </button>
      {open && (
        <form action={formAction} className="space-y-3 rounded-xl border border-line bg-slate-50 p-4">
          <input type="hidden" name="enabled" value={String(turnOn)} />
          <p className="text-sm font-medium text-ink">{label} Google ads?</p>
          <p className="text-sm text-ink-soft">
            {turnOn
              ? "Feed ad slots that members' campaigns leave empty will show Google ads to members without a subscription, on app versions that support it."
              : "No more Google ads will be shown. Members' own ads are not affected."}
          </p>
          <FormMessage state={state} />
          <div className="flex gap-2">
            <button type="submit" disabled={pending || Boolean(state.done)} className={turnOn ? BTN_PRIMARY : BTN_DANGER}>
              {pending ? "Saving…" : `Confirm, ${label.toLowerCase()}`}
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
