"use client";

import { useState, useTransition } from "react";
import { saveAd } from "@/app/business/[account]/ads/actions";
import { AD_AUDIENCES, type AdAudience, type AdDraft, type AdSource } from "@/lib/business/ad-input";
import { zoneName } from "@/lib/business/event-time";
import type { Place } from "@/lib/business/types";
import { AmountField, type AmountPrice } from "./amount-field";
import { PlacePicker } from "./place-picker";
import { Card, Choices, DATE, Field, INPUT, Notice, PRIMARY, SECONDARY, SELECT } from "./ui";

/** Creates or changes an ad. What is typed is checked and saved by `saveAd` on the server. */
export function AdForm({ account, campaignId, source, start, buttons, countries, communities, reach, price, amounts }: {
  account: string;
  /** Null for a new ad. */
  campaignId: string | null;
  source: AdSource;
  start: AdDraft;
  buttons: { code: string; label: string }[];
  countries: Place[];
  communities: Place[];
  /** Who can see such an ad at all. */
  reach: string;
  price: AmountPrice;
  amounts: number[];
}) {
  const [draft, setDraft] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const set = (change: Partial<AdDraft>) => setDraft((d) => ({ ...d, ...change }));

  function save(send: boolean) {
    setError(null);
    startSaving(async () => {
      const result = await saveAd({ account, campaignId, source }, draft, send);
      // Nothing comes back when it worked: the server opens the saved ad.
      if (result?.error) startSaving(() => setError(result.error ?? null));
    });
  }

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save(true);
      }}
    >
      <Card title="What people see">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Headline" wide>
            <input value={draft.headline} onChange={(e) => set({ headline: e.target.value })} required maxLength={300} className={INPUT} />
          </Field>
          <Field label="Text, optional" wide>
            <textarea value={draft.text} onChange={(e) => set({ text: e.target.value })} rows={4} maxLength={2000} className={`${INPUT} py-2.5`} />
          </Field>
          <Field label="Button">
            <select value={draft.button} onChange={(e) => set({ button: e.target.value })} className={SELECT}>
              {!buttons.some((b) => b.code === draft.button) && <option value={draft.button}>Choose</option>}
              {buttons.map((b) => (
                <option key={b.code} value={b.code}>{b.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Name of the campaign, only for you">
            <input value={draft.name} onChange={(e) => set({ name: e.target.value })} required maxLength={200} className={INPUT} />
          </Field>
        </div>
      </Card>

      <Card title="Who sees it">
        <div className="flex flex-col gap-4">
          <Choices
            legend="Show the ad to"
            name="audience"
            options={AD_AUDIENCES}
            wide
            value={draft.audience}
            disabled={saving}
            onChange={(audience) => set({ audience: audience as AdAudience, places: [] })}
          />
          <PlacePicker
            key={draft.audience}
            audience={draft.audience}
            chosen={draft.places}
            countries={countries}
            suggestions={communities}
            disabled={saving}
            onChange={(places) => set({ places })}
          />
          <p className="text-[13px] leading-5 text-muted">{reach}</p>
        </div>
      </Card>

      <Card title="Budget">
        <AmountField label="Budget" choices={amounts} price={price} value={draft.budget} disabled={saving} onChange={(budget) => set({ budget })} />
        <p className="mt-4 text-sm leading-[22px] text-ink-soft">
          The ad is charged per 1,000 views, and it stops when the money runs out. You pay after Diasporum has approved it, and you can still change the amount then.
        </p>
      </Card>

      <Card title="When it runs">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Field label="Starts">
            <input type="datetime-local" value={draft.starts} onChange={(e) => set({ starts: e.target.value })} required className={DATE} />
          </Field>
          <Field label="Ends">
            <input type="datetime-local" value={draft.ends} onChange={(e) => set({ ends: e.target.value })} required className={DATE} />
          </Field>
        </div>
        <p className="mt-3 text-[13px] leading-5 text-muted">
          Times in {zoneName(draft.timezone)}. The ad starts once it is approved and paid, so leave a day or so for that.
        </p>
      </Card>

      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={saving} className={PRIMARY}>{saving ? "Saving…" : "Send for review"}</button>
        <button
          type="button"
          disabled={saving}
          onClick={(e) => {
            if (e.currentTarget.form?.reportValidity()) save(false);
          }}
          className={SECONDARY}
        >
          {campaignId ? "Save for later" : "Save as draft"}
        </button>
      </div>
    </form>
  );
}
