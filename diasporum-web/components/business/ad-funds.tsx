"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { payForAd } from "@/app/business/[account]/ads/actions";
import { amountText } from "@/lib/business/ad-input";
import { adMoney, amountBuys } from "@/lib/business/ads";
import { currencyExponent, toMinor } from "@/lib/business/currency";
import type { AdPaymentMethod } from "@/lib/business/types";
import { AmountField, type AmountPrice } from "./amount-field";
import { Card, Choices, Notice, PRIMARY } from "./ui";

/** How much to pay for an ad, and the way to the payment provider's page. */
export function AdFunds({ campaignId, name, audience, priceWords, price, planned, limits, choices, methods }: {
  campaignId: string;
  name: string;
  audience: string;
  priceWords: string;
  price: AmountPrice;
  /** What the budget still needs. */
  planned: number;
  limits: { min: number; max: number };
  choices: number[];
  methods: AdPaymentMethod[];
}) {
  const text = (amount: number) => amountText(amount, price.currencyCode);
  const money = (amount: number) => adMoney(amount, price.currencyCode);
  const [value, setValue] = useState(() => text(choices.includes(planned) ? planned : choices[Math.floor(choices.length / 2)]));
  const [providerKey, setProviderKey] = useState(methods[0].providerKey);
  // One per visit: a double click pays once, and coming back later is a new payment.
  const [key] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [starting, startPaying] = useTransition();

  // The browser's Back button may show this page as it was left.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => e.persisted && setLeaving(false);
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);

  const method = methods.find((m) => m.providerKey === providerKey) ?? methods[0];
  const card = method.providerKey === "STRIPE";
  const amount = toMinor(value, currencyExponent(price.currencyCode));
  const possible = amount !== null && amount >= limits.min && amount <= limits.max;
  const fixed = limits.min === limits.max;
  const busy = starting || leaving;

  function pay() {
    if (!possible) return;
    setError(null);
    startPaying(async () => {
      const result = await payForAd(campaignId, { amountMinor: amount, providerKey: method.providerKey, key });
      startPaying(() => {
        if (result.url) {
          setLeaving(true);
          window.location.assign(result.url);
        } else setError(result.error ?? "That didn't work. Try again.");
      });
    });
  }

  return (
    <form
      className="flex flex-wrap items-start gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        pay();
      }}
    >
      <Card title={fixed ? "What it costs" : "How much do you want to spend?"} className="flex-[2_1_440px]">
        {fixed ? (
          <p className="text-sm leading-[22px] text-ink-soft">This ad has a fixed price of <strong className="text-ink">{money(limits.max)}</strong> for the whole time it runs.</p>
        ) : (
          <>
            <AmountField label="Amount" choices={choices} price={price} value={value} disabled={busy} onChange={setValue} />
            <p className="mt-5 text-sm leading-[22px] text-ink-soft">
              Your campaign is charged per {price.chargeModel === "CPC" ? "click" : "1,000 views"}, and it stops when the money runs out. You can pause it at any time.
            </p>
          </>
        )}
        {methods.length > 1 && (
          <div className="mt-5">
            <Choices
              legend="How do you want to pay?"
              name="provider"
              options={methods.map((m) => ({ value: m.providerKey, label: m.providerKey === "STRIPE" ? "Card" : m.displayName, detail: `On ${m.displayName}'s secure page.` }))}
              wide
              value={method.providerKey}
              disabled={busy}
              onChange={setProviderKey}
            />
          </div>
        )}
      </Card>
      <Card title="Summary" className="flex-[1_1_300px]">
        <Row label="Campaign">{name}</Row>
        <Row label="Who sees it">{audience}</Row>
        <Row label="Price">{priceWords}</Row>
        {possible && !fixed && <Row label={price.chargeModel === "CPC" ? "Clicks" : "Views"}>{amountBuys(amount, price.chargeModel, price.rateMinor)}</Row>}
        <div className="mt-1 flex justify-between gap-3 border-t border-line pt-3 text-base font-bold text-ink">
          <span>To pay today</span>
          <span className="tabular-nums">{possible ? money(amount) : "Choose an amount"}</span>
        </div>
        {!possible && <p className="mt-2 text-[13px] leading-[18px] text-ink-soft">From {money(limits.min)} to {money(limits.max)}.</p>}
        <div className="mt-4 flex flex-col gap-2.5">
          {error && <Notice tone="red" role="alert">{error}</Notice>}
          <button type="submit" disabled={busy || !possible} className={`${PRIMARY} w-full`}>
            {busy ? "Opening the payment page…" : !possible ? "Pay" : card ? `Pay ${money(amount)} by card` : `Pay ${money(amount)} with ${method.displayName}`}
          </button>
          <p className="text-[13px] leading-[18px] text-muted">
            {card ? "Opens a secure Stripe page for your card details." : `Opens ${method.displayName}'s secure page.`} The ad starts once the payment goes through.
          </p>
        </div>
      </Card>
    </form>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="flex justify-between gap-4 py-2 text-sm text-ink-soft">
      <span className="shrink-0">{label}</span>
      <span className="text-right text-ink [overflow-wrap:anywhere]">{children}</span>
    </p>
  );
}
