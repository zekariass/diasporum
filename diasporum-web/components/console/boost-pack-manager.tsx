"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import { removePack, savePack } from "@/app/admin-console/(dashboard)/ad-pricing/actions";
import { packWorth } from "@/lib/ads/boost-packs";
import { formatMinor } from "@/lib/ads/format";
import type { BoostPackView, RateCardView } from "@/lib/ads/types";
import type { FinanceState } from "@/lib/shop-finance/state";
import { BTN_GHOST, BTN_PRIMARY, FIELD, FormMessage } from "./finance-ui";

/** Boosts sold through the App Store and Google Play: each pack is one store product. */
export function BoostPackManager({ packs, cards }: { packs: BoostPackView[]; cards: RateCardView[] }) {
  return (
    <section className="rounded-2xl border border-line bg-white">
      <div className="border-b border-line px-5 py-3.5">
        <h2 className="text-[15px] font-semibold text-ink">Boost packs in the app stores</h2>
        <p className="mt-0.5 max-w-3xl text-xs text-muted">
          Where members pay through the App Store or Google Play, they buy one of these packs instead of choosing a
          budget. Create a consumable product with the same ID in both stores and set its price there.
        </p>
      </div>
      {packs.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted">No packs yet. Until you add one, boosts can&apos;t be bought through the stores.</p>
      ) : (
        <ul className="divide-y divide-line">
          {packs.map((p) => (
            <li key={p.id} className="px-5 py-4">
              <PackForm pack={p} worth={packWorth(p, cards)} />
            </li>
          ))}
        </ul>
      )}
      <div className="border-t border-line bg-slate-50/60 px-5 py-4">
        <p className="mb-3 text-sm font-semibold text-ink">Add a pack</p>
        <PackForm key={packs.length} />
      </div>
    </section>
  );
}

function PackForm({ pack, worth }: { pack?: BoostPackView; worth?: ReturnType<typeof packWorth> }) {
  const [state, dispatch, pending] = useActionState<FinanceState, FormData>(savePack, {});
  const [removed, remove, removing] = useActionState<FinanceState, FormData>(removePack, {});
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => dispatch(data));
  };
  const onRemove = () => {
    if (!pack || !window.confirm(`Delete the pack of ${pack.views.toLocaleString("en-GB")} views?`)) return;
    const data = new FormData();
    data.set("id", pack.id);
    startTransition(() => remove(data));
  };
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      {pack ? <input type="hidden" name="id" value={pack.id} /> : null}
      <Field label="Views" name="views" defaultValue={pack ? String(pack.views) : ""} numeric width="w-28" />
      <Field label="Over days" name="days" defaultValue={pack ? String(pack.days) : ""} numeric width="w-24" />
      <Field label="Store product ID" name="storeProductId" defaultValue={pack?.storeProductId ?? ""} width="w-64" />
      <label className="flex items-center gap-2 pb-2.5 text-sm text-ink">
        <input type="checkbox" name="active" defaultChecked={pack?.active ?? true} className="size-4 accent-brand-600" />
        On sale
      </label>
      <button type="submit" disabled={pending} className={BTN_PRIMARY}>
        {pending ? "Saving…" : pack ? "Save" : "Add pack"}
      </button>
      {pack ? (
        <button type="button" disabled={removing} onClick={onRemove} className={BTN_GHOST}>
          Delete
        </button>
      ) : null}
      {worth ? (
        <span className="pb-2.5 text-xs text-muted">
          {formatMinor(worth.amountMinor, worth.currencyCode)} at the global price per 1,000 views
        </span>
      ) : null}
      <div className="w-full empty:hidden">
        <FormMessage state={removed.error ? removed : state} />
      </div>
    </form>
  );
}

function Field({ label, name, defaultValue, numeric, width }: { label: string; name: string; defaultValue: string; numeric?: boolean; width: string }) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-ink-soft">{label}</span>
      <input name={name} required defaultValue={defaultValue} inputMode={numeric ? "numeric" : undefined} autoComplete="off" className={`${FIELD} mt-1 block ${width}`} />
    </label>
  );
}
