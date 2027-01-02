"use client";

import Link from "next/link";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { addShopAccount, addTicketAccount, loadPayoutFields } from "@/app/business/[account]/money/accounts/actions";
import { KINDS, fieldLabel, ticketAccountKinds, type CurrencyChoice, type ShopAccountDraft, type TicketAccountDraft } from "@/lib/business/payout-accounts";
import type { PayoutFields, Place } from "@/lib/business/types";
import { Choices, Field, INPUT, Notice, PRIMARY, SECONDARY, SELECT, Tick } from "./ui";
import { useChange } from "./use-change";

const KIND_DETAILS: Record<string, string> = {
  BANK_ACCOUNT: "We send your money by bank transfer.",
  MOBILE_MONEY: "We send your money to a phone number.",
  OTHER: "Describe it and our team takes a look.",
};
const kindOptions = (kinds: string[]) => kinds.map((kind) => ({ value: kind, label: KINDS[kind] ?? kind, detail: KIND_DETAILS[kind] ?? "" }));
/** Account numbers stay out of the browser's suggestions and spelling help. */
const SECRET = { autoComplete: "off", spellCheck: false, className: INPUT } as const;

/** A bank or mobile money account for the sales of a shop. */
export function ShopAccountForm({ account, shopId, kinds, back }: { account: string; shopId: string; kinds: { kind: string; currencies: string[] }[]; back: string }) {
  const [draft, setDraft] = useState<ShopAccountDraft>({ kind: kinds[0].kind, currency: kinds[0].currencies[0], holder: "", bank: "", number: "" });
  const { error, busy, run } = useChange();
  const set = (change: Partial<ShopAccountDraft>) => setDraft((d) => ({ ...d, ...change }));
  const currenciesOf = (kind: string) => kinds.find((k) => k.kind === kind)?.currencies ?? [];
  const phone = draft.kind === "MOBILE_MONEY";
  function choose(kind: string) {
    const currencies = currenciesOf(kind);
    set({ kind, number: "", currency: currencies.includes(draft.currency) ? draft.currency : currencies[0] });
  }
  return (
    <Frame error={error} busy={busy} back={back} onSubmit={() => run(() => addShopAccount(account, shopId, draft))}>
      {kinds.length > 1 && <Choices legend="Kind of account" name="kind" options={kindOptions(kinds.map((k) => k.kind))} wide value={draft.kind} onChange={choose} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name on the account">
          <input value={draft.holder} onChange={(e) => set({ holder: e.target.value })} required minLength={2} maxLength={140} autoComplete="off" className={INPUT} />
        </Field>
        <Field label="Currency">
          <select value={draft.currency} onChange={(e) => set({ currency: e.target.value })} className={SELECT}>
            {currenciesOf(draft.kind).map((code) => <option key={code}>{code}</option>)}
          </select>
        </Field>
        {phone ? (
          <Field label="Mobile money number, with the country code">
            <input value={draft.number} onChange={(e) => set({ number: e.target.value })} required inputMode="tel" maxLength={40} {...SECRET} />
          </Field>
        ) : (
          <>
            <Field label="Bank">
              <input value={draft.bank} onChange={(e) => set({ bank: e.target.value })} required minLength={2} maxLength={120} autoComplete="off" className={INPUT} />
            </Field>
            <Field label="Account number or IBAN">
              <input value={draft.number} onChange={(e) => set({ number: e.target.value })} required maxLength={60} {...SECRET} />
            </Field>
          </>
        )}
      </div>
    </Frame>
  );
}

/** An account for ticket sales: what it needs depends on its country. */
export function TicketAccountForm({ account, countries, currencies, start, isFirst, back }: {
  account: string;
  countries: Place[];
  currencies: CurrencyChoice[];
  start: { countryId: string; fields: PayoutFields[]; currency: string };
  /** There is no other account yet. */
  isFirst: boolean;
  back: string;
}) {
  const [country, setCountry] = useState({ id: start.countryId, fields: start.fields, failed: false });
  const [draft, setDraft] = useState<Omit<TicketAccountDraft, "countryId">>({
    kind: ticketAccountKinds(start.fields)[0], currency: start.currency, holder: "", fields: {}, other: "", first: isFirst,
  });
  const [loading, load] = useTransition();
  const wanted = useRef(start.countryId);
  const { error, busy, run } = useChange();
  const set = (change: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...change }));
  const needs = country.fields.find((f) => f.payoutMethod === draft.kind);

  function chooseCountry(id: string) {
    wanted.current = id;
    setCountry({ id, fields: [], failed: false });
    if (!id) return;
    load(async () => {
      const fields = await loadPayoutFields(id);
      // Another country may have been chosen since.
      if (wanted.current !== id) return;
      load(() => {
        setCountry({ id, fields: fields ?? [], failed: fields === null });
        set({ kind: ticketAccountKinds(fields ?? [])[0], fields: {} });
      });
    });
  }

  return (
    <Frame
      error={error}
      busy={busy}
      waiting={loading || !country.id || country.failed}
      back={back}
      onSubmit={() => run(() => addTicketAccount(account, { ...draft, countryId: country.id }))}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Country of the account">
          <select value={country.id} onChange={(e) => chooseCountry(e.target.value)} required className={SELECT}>
            <option value="">Choose a country</option>
            {countries.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Currency">
          <select value={draft.currency} onChange={(e) => set({ currency: e.target.value })} required className={SELECT}>
            <option value="">Choose a currency</option>
            {currencies.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
        </Field>
      </div>
      {loading && <p role="status" className="text-sm text-muted">Loading what this country needs…</p>}
      {country.failed && (
        <Notice tone="red" role="alert">
          We couldn&apos;t load what this country needs.{" "}
          <button type="button" onClick={() => chooseCountry(country.id)} className="font-semibold underline">Try again</button>
        </Notice>
      )}
      {!loading && !country.failed && country.id && (
        <>
          <Choices legend="Kind of account" name="kind" options={kindOptions(ticketAccountKinds(country.fields))} wide value={draft.kind} onChange={(kind) => set({ kind, fields: {} })} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name on the account">
              <input value={draft.holder} onChange={(e) => set({ holder: e.target.value })} required maxLength={200} autoComplete="off" className={INPUT} />
            </Field>
            {needs && [...needs.requiredFields, ...needs.optionalFields].map((key) => {
              const required = needs.requiredFields.includes(key);
              return (
                <Field key={`${country.id}-${draft.kind}-${key}`} label={`${fieldLabel(needs, key)}${required ? "" : " (optional)"}`}>
                  <input value={draft.fields[key] ?? ""} onChange={(e) => set({ fields: { ...draft.fields, [key]: e.target.value } })} required={required} maxLength={200} {...SECRET} />
                </Field>
              );
            })}
            {draft.kind === "OTHER" && (
              <Field label="How you want to be paid" wide>
                <textarea value={draft.other} onChange={(e) => set({ other: e.target.value })} required maxLength={1000} rows={4} autoComplete="off" className={`${INPUT} py-2.5`} />
              </Field>
            )}
          </div>
        </>
      )}
      {!isFirst && <Tick label="Suggest this account first" detail="When you ask for a payout, it is chosen already." checked={draft.first} onChange={(first) => set({ first })} />}
    </Frame>
  );
}

function Frame({ error, busy, waiting = false, back, onSubmit, children }: {
  error: string | null;
  busy: boolean;
  /** Something is still missing that has to load or be chosen. */
  waiting?: boolean;
  back: string;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <form
      autoComplete="off"
      className="flex max-w-3xl flex-col gap-5 rounded-2xl border border-line bg-white px-5 py-6 sm:px-6"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {children}
      <p className="text-[13px] leading-[18px] text-muted">
        The details are stored encrypted, and afterwards only the last digits are shown. Dyaspor checks the account before the first payout.
      </p>
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || waiting} className={PRIMARY}>{busy ? "Saving…" : "Save account"}</button>
        <Link href={back} className={SECONDARY}>Cancel</Link>
      </div>
    </form>
  );
}
