"use client";

import Link from "next/link";
import { useState } from "react";
import { buyLabel, describeParcel, type OrderTarget } from "@/app/business/[account]/orders/actions";
import { money } from "@/lib/business/format";
import { arrival, rateKey, type PackLine, type ParcelDraft } from "@/lib/business/parcels";
import type { LabelRate } from "@/lib/business/types";
import { Card, Field, INPUT, Notice, PRIMARY, SECONDARY, SELECT } from "./ui";
import { useChange } from "./use-change";

/** What is in the parcel, how heavy and how big it is. */
export function ParcelForm({ target, changing, lines, start, back }: {
  target: OrderTarget;
  /** The parcel that is described again. */
  changing: string | null;
  lines: PackLine[];
  start: ParcelDraft;
  back: string;
}) {
  const [draft, setDraft] = useState(start);
  const { error, busy, run } = useChange();
  const size = (key: Exclude<keyof ParcelDraft, "items">, label: string) => (
    <Field label={label}>
      <input value={draft[key]} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} required maxLength={8} inputMode="decimal" autoComplete="off" className={INPUT} />
    </Field>
  );
  return (
    <form
      className="flex max-w-3xl flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => describeParcel(target, changing, draft));
      }}
    >
      <Card title="What goes in">
        <ul className="flex flex-col gap-3">
          {lines.map((l) => (
            <li key={l.id}>
              <label className="flex items-center justify-between gap-4 text-sm text-ink">
                <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{l.name}</span>
                <select
                  value={draft.items[l.id]}
                  onChange={(e) => setDraft((d) => ({ ...d, items: { ...d.items, [l.id]: Number(e.target.value) } }))}
                  className={`${SELECT} w-32! shrink-0`}
                >
                  {Array.from({ length: l.quantity + 1 }, (_, n) => <option key={n} value={n}>{n === 0 ? "None" : n === l.quantity && n > 1 ? `All ${n}` : n}</option>)}
                </select>
              </label>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[13px] leading-[18px] text-muted">What you leave out can go into another parcel.</p>
      </Card>
      <Card title="Weight and size">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {size("weight", "Weight, kg")}
          {size("length", "Length, cm")}
          {size("width", "Width, cm")}
          {size("height", "Height, cm")}
        </div>
        <p className="mt-3 text-[13px] leading-[18px] text-muted">Measure the packed parcel. Delivery companies can charge more or refuse it when these are wrong.</p>
      </Card>
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={PRIMARY}>{busy ? "Saving…" : "See prices"}</button>
        <Link href={back} className={SECONDARY}>Cancel</Link>
      </div>
    </form>
  );
}

/** The prices for a parcel. Asking again brings new ones, so the choice is kept by its service. */
export function RatesForm({ target, parcelId, rates }: { target: OrderTarget; parcelId: string; rates: LabelRate[] }) {
  const [chosen, setChosen] = useState(rateKey(rates[0]));
  const { error, busy, run } = useChange();
  const rate = rates.find((r) => rateKey(r) === chosen) ?? rates[0];
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => buyLabel(target, parcelId, rate.rateId));
      }}
    >
      <Card flush title="Choose a delivery company">
        <div role="radiogroup" aria-label="Choose a delivery company" className="divide-y divide-line">
          {rates.map((r) => (
            <label key={r.rateId} className={`flex min-h-11 cursor-pointer items-center gap-3.5 px-5 py-3.5 ${r === rate ? "bg-brand-50" : "hover:bg-background"}`}>
              <input type="radio" name="rate" checked={r === rate} disabled={busy} onChange={() => setChosen(rateKey(r))} className="size-4 shrink-0 accent-brand-600" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink [overflow-wrap:anywhere]">{r.carrierName}, {r.serviceName}</span>
                <span className="block text-[13px] leading-[18px] text-ink-soft">{arrival(r)}</span>
              </span>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-ink">{money(r.amount)}</span>
            </label>
          ))}
        </div>
      </Card>
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-col gap-2.5">
        <button type="submit" disabled={busy} className={`${PRIMARY} self-start`}>{busy ? "Buying the label…" : `Buy label for ${money(rate.amount)}`}</button>
        <p className="text-[13px] leading-[18px] text-muted">The price comes off your earnings, so you don&apos;t pay by card. You can cancel a label you haven&apos;t used.</p>
      </div>
    </form>
  );
}
