"use client";

import Link from "next/link";
import { useState } from "react";
import { saveCode } from "@/app/business/[account]/events/[eventId]/codes/actions";
import { createCode } from "@/app/business/[account]/products/codes/actions";
import { exampleOrder, takesOff, type CodeDraft } from "@/lib/business/codes";
import { money } from "@/lib/business/format";
import type { Money } from "@/lib/business/types";
import { DATE, Field, INPUT, Notice, PRIMARY, SECONDARY } from "./ui";
import { useChange } from "./use-change";

export interface TicketChoice {
  id: string;
  name: string;
  price: Money;
}

type Target =
  | { kind: "shop"; account: string; shopId: string }
  | { kind: "event"; account: string; eventId: string; /** Null for a new code. */ codeId: string | null; tickets: TicketChoice[]; /** The buyer pays some or all of the booking fee. */ buyerPaysFee: boolean };

const SHOP_KINDS = [["PERCENTAGE", "Percent off"], ["FIXED_AMOUNT", "Amount off"], ["FREE_SHIPPING", "Free delivery"]] as const;
const EVENT_KINDS = [["PERCENTAGE", "Percent off"], ["FIXED_AMOUNT", "Amount off each ticket"]] as const;

/** Makes a code for a shop or an event, or changes an event's. Next to it: what a buyer would pay. */
export function CodeForm({ target, start, currency, back }: { target: Target; start: CodeDraft; currency: string; back: string }) {
  const [draft, setDraft] = useState(start);
  const { error, busy, run } = useChange();
  const set = (change: Partial<CodeDraft>) => setDraft((d) => ({ ...d, ...change }));
  const shop = target.kind === "shop";
  const changing = target.kind === "event" && target.codeId !== null;
  const percent = draft.kind === "PERCENTAGE";
  const free = draft.kind === "FREE_SHIPPING";
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <form
        className="flex min-w-0 flex-col gap-5 rounded-2xl border border-line bg-white px-5 py-6 sm:px-6"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => (target.kind === "shop" ? createCode({ account: target.account, shopId: target.shopId }, draft) : saveCode({ account: target.account, eventId: target.eventId, codeId: target.codeId }, draft)));
        }}
      >
        {changing ? (
          <p className="text-sm leading-[22px] text-ink-soft">{start.code} stays the same, and so does the kind of discount. Orders already placed keep the price they paid.</p>
        ) : (
          <>
            <Field label="Code">
              <input
                value={draft.code}
                onChange={(e) => set({ code: e.target.value.toUpperCase() })}
                required
                maxLength={shop ? 64 : 50}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                aria-describedby="code-hint"
                className={INPUT}
              />
              <Hint id="code-hint">Letters and numbers, with no spaces. Buyers type this when they pay.</Hint>
            </Field>
            <div role="radiogroup" aria-labelledby="gives">
              <p id="gives" className="text-sm font-medium text-ink-soft">What it gives</p>
              <div className="flex flex-wrap gap-x-6">
                {(shop ? SHOP_KINDS : EVENT_KINDS).map(([kind, label]) => (
                  <label key={kind} className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-ink">
                    <input type="radio" name="kind" checked={draft.kind === kind} onChange={() => set({ kind, value: "" })} className="size-4 accent-brand-600" />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          </>
        )}
        {(!free || shop) && (
          <div className="grid gap-4 sm:grid-cols-2">
            {!free && (
              <Field label={percent ? "Percent off" : `${shop ? "Amount off" : "Amount off each ticket"}, in ${currency}`}>
                <input value={draft.value} onChange={(e) => set({ value: e.target.value })} required inputMode="decimal" autoComplete="off" className={INPUT} />
              </Field>
            )}
            {shop && (
              <Field label={`Smallest order, in ${currency} (optional)`}>
                <input value={draft.minimum} onChange={(e) => set({ minimum: e.target.value })} inputMode="decimal" autoComplete="off" placeholder="None" className={INPUT} />
              </Field>
            )}
          </div>
        )}
        {target.kind === "event" && (
          // Not a <fieldset>: Safari leaves an empty strip under one.
          <div role="group" aria-labelledby="works-for">
            <p id="works-for" className="text-sm font-medium text-ink-soft">Works for</p>
            <div className="flex flex-wrap gap-x-6">
              {target.tickets.map((t) => (
                <label key={t.id} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2.5 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={draft.tickets.includes(t.id)}
                    onChange={(e) => set({ tickets: e.target.checked ? [...draft.tickets, t.id] : draft.tickets.filter((id) => id !== t.id) })}
                    className="size-4 shrink-0 accent-brand-600"
                  />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{t.name}, {t.price.amountMinor === 0 ? "free" : money(t.price)}</span>
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Uses in all (optional)">
            <input value={draft.limit} onChange={(e) => set({ limit: e.target.value })} inputMode="numeric" autoComplete="off" placeholder="No limit" className={INPUT} />
          </Field>
          <Field label="Uses per buyer (optional)">
            <input value={draft.perBuyer} onChange={(e) => set({ perBuyer: e.target.value })} inputMode="numeric" autoComplete="off" placeholder="No limit" className={INPUT} />
          </Field>
        </div>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label="Starts">
            <input type="date" value={draft.starts} onChange={(e) => set({ starts: e.target.value })} required className={DATE} />
          </Field>
          <Field label={shop ? "Ends" : "Ends (optional)"}>
            <input type="date" value={draft.ends} min={draft.starts || undefined} onChange={(e) => set({ ends: e.target.value })} required={shop} aria-describedby="ends-hint" className={DATE} />
            <Hint id="ends-hint">{shop ? "Works until the end of this day." : "Leave empty to keep it going until sales close."}</Hint>
          </Field>
        </div>
        {error && <Notice tone="red" role="alert">{error}</Notice>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className={PRIMARY}>{busy ? "Saving…" : changing ? "Save changes" : "Create code"}</button>
          <Link href={back} className={SECONDARY}>Cancel</Link>
        </div>
      </form>
      <Example
        draft={draft}
        currency={currency}
        tickets={target.kind === "event" ? target.tickets : null}
        pays={target.kind === "event" && target.buyerPaysFee ? "Buyer pays, before the booking fee" : "Buyer pays"}
      />
    </div>
  );
}

function Hint({ id, children }: { id: string; children: string }) {
  return <span id={id} className="text-[13px] font-normal leading-[18px] text-muted">{children}</span>;
}

/** `tickets` is null for a shop. */
function Example({ draft, currency, tickets, pays }: { draft: CodeDraft; currency: string; tickets: TicketChoice[] | null; pays: string }) {
  const picked = tickets?.filter((t) => draft.tickets.includes(t.id) && t.price.amountMinor > 0) ?? [];
  const ticket = picked[0] ?? tickets?.find((t) => t.price.amountMinor > 0);
  if (tickets && !ticket) return null;
  const price = ticket?.price ?? exampleOrder(draft, currency);
  const off = takesOff(draft, price);
  const free = draft.kind === "FREE_SHIPPING";
  return (
    <section aria-label="Example" className="flex min-w-0 flex-col gap-1 rounded-2xl border border-line bg-white px-5 py-5 sm:px-6">
      <h2 className="text-[15px] font-semibold text-ink">{tickets ? "Example ticket" : "Example order"}</h2>
      <Line label={!ticket ? "Products" : /ticket/i.test(ticket.name) ? ticket.name : `${ticket.name} ticket`} text={money(price)} />
      <Line label={draft.code.trim() || "Your code"} text={free ? "Free delivery" : `${off > 0 ? "−" : ""}${money({ ...price, amountMinor: off })}`} />
      <p className="mt-1 flex justify-between gap-4 border-t border-[#d3cfc8] pt-2 text-sm font-bold text-ink">
        <span>{pays}</span>
        <span className="shrink-0 tabular-nums">{money({ ...price, amountMinor: price.amountMinor - off })}</span>
      </p>
      {!tickets && !free && <p className="text-[13px] leading-[18px] text-muted">Delivery is added on top.</p>}
      <p className="mt-2 text-[13px] leading-[18px] text-muted">The discount comes out of what you earn. Dyaspor&apos;s fee is worked out on the lower price.</p>
    </section>
  );
}

function Line({ label, text }: { label: string; text: string }) {
  return (
    <p className="flex justify-between gap-4 py-1 text-sm text-ink-soft">
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
      <span className="shrink-0 tabular-nums">{text}</span>
    </p>
  );
}
