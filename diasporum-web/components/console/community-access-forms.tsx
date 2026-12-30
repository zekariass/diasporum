"use client";

import { useActionState } from "react";
import {
  setCommunityActiveAction,
  setModuleAction,
  waiveCountryChangeAction,
} from "@/app/admin-console/(dashboard)/community-access/actions";
import type { FinanceState } from "@/lib/shop-finance/state";
import { BTN_DANGER, BTN_GHOST, BTN_PRIMARY, FIELD, FormMessage } from "./finance-ui";

/** On/off buttons for one module at one scope. Both ask first, spelling out what changes. */
export function ModuleSwitch({
  moduleKey,
  countryId,
  communityId,
  own,
  onImpact,
  offImpact,
}: {
  moduleKey: string;
  countryId: string | null;
  communityId: string | null;
  /** The value stored at exactly this scope, or null when the scope inherits. */
  own: boolean | null;
  onImpact: string;
  offImpact: string;
}) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(setModuleAction, {});
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        {[true, false].map((enabled) => (
          <form
            key={String(enabled)}
            action={formAction}
            onSubmit={(e) => {
              if (!window.confirm(enabled ? onImpact : offImpact)) e.preventDefault();
            }}
          >
            <input type="hidden" name="moduleKey" value={moduleKey} />
            <input type="hidden" name="enabled" value={String(enabled)} />
            <input type="hidden" name="countryId" value={countryId ?? ""} />
            <input type="hidden" name="communityId" value={communityId ?? ""} />
            <button
              type="submit"
              disabled={pending || own === enabled}
              aria-pressed={own === enabled}
              className={own === enabled ? (enabled ? BTN_PRIMARY : BTN_DANGER) : BTN_GHOST}
            >
              {enabled ? "On" : "Off"}
            </button>
          </form>
        ))}
      </div>
      <FormMessage state={state} />
    </div>
  );
}

/** Activate / deactivate a community. Deactivating asks first. */
export function CommunityActiveToggle({ communityId, name, active }: { communityId: string; name: string; active: boolean }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(setCommunityActiveAction, {});
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        const question = active
          ? `Deactivate ${name}? Inactive communities are no longer offered to members.`
          : `Activate ${name}? It is offered to members again.`;
        if (!window.confirm(question)) e.preventDefault();
      }}
      className="space-y-1"
    >
      <input type="hidden" name="communityId" value={communityId} />
      <input type="hidden" name="active" value={String(!active)} />
      <button type="submit" disabled={pending} className={active ? BTN_GHOST : BTN_PRIMARY}>
        {pending ? "Saving…" : active ? "Deactivate" : "Activate"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

/** Support override: waive a member's waiting period after changing their countries. */
export function CountryChangeWaiverForm() {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(waiveCountryChangeAction, {});
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (!window.confirm("Waive this member's country-change wait? Their recent moves stop counting, so they can change countries again now.")) {
          e.preventDefault();
        }
      }}
      className="flex flex-wrap items-end gap-3"
    >
      <label className="block min-w-72 flex-1">
        <span className="text-xs font-medium text-ink-soft">Member&apos;s user ID</span>
        <input name="userId" required pattern="[0-9a-fA-F-]{36}" placeholder="00000000-0000-0000-0000-000000000000" className={`${FIELD} mt-1 block w-full font-mono`} />
      </label>
      <button type="submit" disabled={pending} className={BTN_PRIMARY}>
        {pending ? "Waiving…" : "Waive wait"}
      </button>
      <div className="basis-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}
