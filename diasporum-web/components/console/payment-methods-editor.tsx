"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import {
  saveAccounts,
  savePlatforms,
  toggleMethod,
} from "@/app/admin-console/(dashboard)/billing/payment-methods/actions";
import { MANUAL_TRANSFER, MAX_ACCOUNTS, PLATFORMS, platformSummary } from "@/lib/billing/payment-methods";
import type { CountryPaymentMethods, PaymentMethodsView, TransferAccount } from "@/lib/billing/types";
import type { FinanceState } from "@/lib/shop-finance/state";
import { BTN_GHOST, BTN_PRIMARY, FIELD, FormMessage } from "./finance-ui";
import { Badge } from "./ui";

const LABEL = "text-xs font-medium text-ink-soft";

/** On a platform that is ticked, members use the country's own methods instead of the store. */
export function PlatformsForm({ country }: { country: CountryPaymentMethods }) {
  const [state, dispatch, pending] = useActionState<FinanceState, FormData>(savePlatforms, {});
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => dispatch(data));
  };
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <input type="hidden" name="countryId" value={country.countryId} />
      <div className="grid gap-3 sm:grid-cols-2">
        {PLATFORMS.map((p) => (
          <label key={p.key} className="flex items-start gap-2.5 rounded-xl border border-line p-4 text-sm text-ink">
            <input
              type="checkbox"
              name={p.key}
              defaultChecked={country.localPaymentPlatforms.includes(p.key)}
              className="mt-0.5 size-4 accent-brand-600"
            />
            <span>
              <span className="font-semibold">{p.label}</span>
              <span className="mt-0.5 block text-xs text-muted">Now: {platformSummary(country, p.key)}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="max-w-3xl text-xs text-muted">
        Unticked, members on that platform pay through its app store. Apple and Google ask apps to sell Premium and
        boosts through their own stores, so they can turn down an app that offers other methods. If a review is
        refused for this reason, untick the platform here; no new app version is needed.
      </p>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={BTN_PRIMARY}>
          {pending ? "Saving…" : "Save"}
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function MethodRow({ method }: { method: CountryPaymentMethods["methods"][number] }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(toggleMethod, {});
  const manual = method.providerKey === MANUAL_TRANSFER;
  const [tone, status] = method.ready
    ? (["success", "Ready"] as const)
    : method.active
      ? (["warning", manual ? "Needs an account" : "Needs its keys on the server"] as const)
      : (["neutral", "Off"] as const);
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-semibold text-ink">
          {method.displayName} <Badge tone={tone}>{status}</Badge>
        </p>
        <p className="mt-0.5 text-xs text-muted">
          {manual
            ? "Members pay into an account below and enter the reference. veritas.et checks it; what it can't confirm waits in payment proofs."
            : "Members pay on the provider's page. The payment is confirmed automatically."}
        </p>
      </div>
      <form
        action={formAction}
        onSubmit={(e) => {
          if (method.active && !window.confirm(`Switch off ${method.displayName}? Members can no longer start a payment with it.`)) {
            e.preventDefault();
          }
        }}
        className="flex items-center gap-3"
      >
        <input type="hidden" name="providerKey" value={method.providerKey} />
        <input type="hidden" name="active" value={String(!method.active)} />
        <FormMessage state={state.error ? state : {}} />
        <button type="submit" disabled={pending} className={BTN_GHOST}>
          {pending ? "Saving…" : method.active ? "Switch off" : "Switch on"}
        </button>
      </form>
    </li>
  );
}

const EMPTY: TransferAccount = { bank: null, bankName: "", accountName: "", accountNumber: "" };
const OTHER = "OTHER";

/** Replaces the whole list at once, so it always matches what is on the screen. */
export function AccountsForm({
  country,
  checkedBanks,
}: {
  country: CountryPaymentMethods;
  checkedBanks: PaymentMethodsView["checkedBanks"];
}) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(saveAccounts, {});
  const [rows, setRows] = useState<(TransferAccount & { key: number })[]>(() =>
    (country.accounts.length > 0 ? country.accounts : [{ ...EMPTY, bank: checkedBanks[0]?.key ?? null }]).map((a, i) => ({
      ...a,
      key: i,
    })),
  );
  const [nextKey, setNextKey] = useState(rows.length);
  const change = (key: number, patch: Partial<TransferAccount>) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const add = () => {
    const free = checkedBanks.find((b) => !rows.some((r) => r.bank === b.key));
    setRows([...rows, { ...EMPTY, bank: free?.key ?? null, key: nextKey }]);
    setNextKey(nextKey + 1);
  };

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="countryId" value={country.countryId} />
      <input
        type="hidden"
        name="accounts"
        value={JSON.stringify(rows.map(({ bank, bankName, accountName, accountNumber }) => ({ bank, bankName, accountName, accountNumber })))}
      />
      <p className="max-w-3xl text-sm text-ink-soft">
        Members see these and choose the one they paid. Write the holder&apos;s name exactly as the bank prints it on
        receipts: the automatic check compares it. Transfers to a bank that isn&apos;t in the list are checked by hand.
      </p>
      {rows.length === 0 ? <p className="text-sm text-muted">No accounts. Manual transfer isn&apos;t offered without one.</p> : null}
      <ul className="space-y-3">
        {rows.map((r, i) => (
          <li key={r.key} className="flex flex-wrap items-end gap-3 rounded-xl border border-line p-4">
            <label className="block">
              <span className={LABEL}>Bank</span>
              <select
                value={r.bank ?? OTHER}
                onChange={(e) => change(r.key, { bank: e.target.value === OTHER ? null : e.target.value, bankName: "" })}
                className={`${FIELD} mt-1 block w-60`}
              >
                {checkedBanks.map((b) => (
                  <option key={b.key} value={b.key}>
                    {b.name}
                  </option>
                ))}
                <option value={OTHER}>Another bank</option>
              </select>
            </label>
            {r.bank === null ? (
              <label className="block">
                <span className={LABEL}>Bank name</span>
                <input value={r.bankName} maxLength={60} onChange={(e) => change(r.key, { bankName: e.target.value })} className={`${FIELD} mt-1 block w-44`} />
              </label>
            ) : null}
            <label className="block">
              <span className={LABEL}>Account holder</span>
              <input value={r.accountName} maxLength={120} onChange={(e) => change(r.key, { accountName: e.target.value })} className={`${FIELD} mt-1 block w-60`} />
            </label>
            <label className="block">
              <span className={LABEL}>Account or phone number</span>
              <input value={r.accountNumber} maxLength={40} inputMode="numeric" onChange={(e) => change(r.key, { accountNumber: e.target.value })} className={`${FIELD} mt-1 block w-48`} />
            </label>
            <button
              type="button"
              className={BTN_GHOST}
              aria-label={`Remove account ${i + 1}`}
              onClick={() => setRows(rows.filter((x) => x.key !== r.key))}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={BTN_GHOST} disabled={rows.length >= MAX_ACCOUNTS} onClick={add}>
          Add an account
        </button>
        <button type="submit" disabled={pending} className={BTN_PRIMARY}>
          {pending ? "Saving…" : "Save accounts"}
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
