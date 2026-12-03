"use client";

import { useActionState, useMemo, useState } from "react";
import {
  createRate,
  removeRate,
  toggleRate,
  updateRate,
  type RateCardState,
} from "@/app/admin-console/(dashboard)/ad-pricing/actions";
import { formatMinor, majorString } from "@/lib/ads/format";
import type { ChargeModel, RateCardView } from "@/lib/ads/types";
import type { CountryView } from "@/lib/taxonomy/types";

const MODELS: { value: ChargeModel; label: string; unit: string }[] = [
  { value: "FLAT", label: "Fixed fee", unit: "per day" },
  { value: "CPM", label: "CPM", unit: "per 1,000 impressions" },
  { value: "CPC", label: "CPC", unit: "per click" },
];

function modelMeta(model: string) {
  return MODELS.find((m) => m.value === model) ?? { value: model, label: model, unit: "" };
}

/** Full rate-card management surface: create rows, edit rates, toggle or delete them. */
export function RateCardManager({ cards, countries }: { cards: RateCardView[]; countries: CountryView[] }) {
  const sortedCountries = useMemo(
    () => [...countries].sort((a, b) => a.name.localeCompare(b.name)),
    [countries],
  );

  // A handful of rows per country — grouping on every render is cheaper than
  // fighting the React compiler over nested memoization.
  const global = cards.filter((c) => c.countryId === null);
  const names = new Map(sortedCountries.map((c) => [c.id, c.name] as const));
  const grouped = new Map<string, RateCardView[]>();
  for (const card of cards.filter((c) => c.countryId !== null)) {
    const rows = grouped.get(card.countryId as string) ?? [];
    rows.push(card);
    grouped.set(card.countryId as string, rows);
  }
  // Countries alphabetically, models in offer order within each group.
  const byCountry = [...grouped.entries()]
    .map(([id, rows]) => ({
      id,
      name: names.get(id) ?? rows[0]?.countryName ?? "Unknown country",
      rows: [...rows].sort((a, b) => a.chargeModel.localeCompare(b.chargeModel)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="space-y-8">
      <CreateForm cards={cards} countries={sortedCountries} />

      <section className="overflow-hidden rounded-2xl border border-line bg-white">
        <div className="border-b border-line px-5 py-3.5">
          <h2 className="text-[15px] font-semibold text-ink">Global defaults</h2>
          <p className="mt-0.5 text-xs text-muted">
            Charged in every market without a country override. Missing models are unavailable in those markets.
          </p>
        </div>
        <RateRows rows={[...global].sort((a, b) => a.chargeModel.localeCompare(b.chargeModel))} />
      </section>

      {byCountry.map((group) => (
        <section key={group.id} className="overflow-hidden rounded-2xl border border-line bg-white">
          <div className="border-b border-line px-5 py-3.5">
            <h2 className="text-[15px] font-semibold text-ink">{group.name}</h2>
            <p className="mt-0.5 text-xs text-muted">
              Overrides the global default for the listed charge models; the rest fall back to global.
            </p>
          </div>
          <RateRows rows={group.rows} />
        </section>
      ))}
    </div>
  );
}

function RateRows({ rows }: { rows: RateCardView[] }) {
  if (rows.length === 0) {
    return <p className="px-5 py-4 text-sm text-muted">No rates configured.</p>;
  }
  return (
    <ul className="divide-y divide-line">
      {rows.map((row) => (
        <RateRow key={row.id} row={row} />
      ))}
    </ul>
  );
}

function RateRow({ row }: { row: RateCardView }) {
  const [state, formAction, pending] = useActionState<RateCardState, FormData>(updateRate, {});
  const meta = modelMeta(row.chargeModel);

  return (
    <li className={`px-5 py-4 ${row.active ? "" : "bg-slate-50/60"}`}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="min-w-40">
          <p className="text-sm font-semibold text-ink">
            {meta.label}
            {!row.active && <span className="ml-2 text-xs font-medium text-slate-500">(inactive)</span>}
          </p>
          <p className="text-xs text-muted">{meta.unit}</p>
        </div>

        <form action={formAction} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={row.id} />
          <input type="hidden" name="currencyCode" value={row.currencyCode} />
          <label className="block">
            <span className="text-xs font-medium text-ink-soft">Rate ({row.currencyCode})</span>
            <input
              name="rate"
              type="text"
              inputMode="decimal"
              required
              defaultValue={majorString(row.rateMinor, row.currencyCode)}
              aria-invalid={Boolean(state.rateError)}
              className="mt-1 block w-32 rounded-lg border border-line px-2.5 py-1.5 text-sm text-ink outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
            />
          </label>
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-700 disabled:cursor-wait disabled:opacity-60"
          >
            {pending ? "Saving…" : "Save rate"}
          </button>
          <span className="pb-1.5 text-xs text-muted">currently {formatMinor(row.rateMinor, row.currencyCode)}</span>
        </form>

        <div className="ml-auto flex items-center gap-2">
          <form action={toggleRate}>
            <input type="hidden" name="id" value={row.id} />
            <input type="hidden" name="active" value={String(row.active)} />
            <button
              type="submit"
              className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink-soft transition hover:bg-slate-50"
            >
              {row.active ? "Deactivate" : "Activate"}
            </button>
          </form>
          <form
            action={removeRate}
            onSubmit={(e) => {
              if (!window.confirm(`Delete the ${meta.label} rate${row.countryId ? "" : " (global default)"}? Markets relying on it lose this pricing option.`)) {
                e.preventDefault();
              }
            }}
          >
            <input type="hidden" name="id" value={row.id} />
            <button
              type="submit"
              className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50"
            >
              Delete
            </button>
          </form>
        </div>
      </div>
      {(state.error || state.rateError) && (
        <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
          {state.rateError ?? state.error}
        </p>
      )}
    </li>
  );
}

function CreateForm({ cards, countries }: { cards: RateCardView[]; countries: CountryView[] }) {
  const [state, formAction, pending] = useActionState<RateCardState, FormData>(createRate, {});
  const [countryId, setCountryId] = useState("");
  const [chargeModel, setChargeModel] = useState<ChargeModel>("FLAT");

  // One currency per country: prefill from that market's existing rows so admins
  // can't accidentally trip the consistency rule.
  const existingCurrency = useMemo(() => {
    const rows = cards.filter((c) => (countryId === "" ? c.countryId === null : c.countryId === countryId));
    return rows[0]?.currencyCode ?? "";
  }, [cards, countryId]);
  const [currencyTouched, setCurrencyTouched] = useState(false);
  const [currency, setCurrency] = useState("");
  const effectiveCurrency = currencyTouched ? currency : existingCurrency;

  const duplicate = cards.some(
    (c) => c.chargeModel === chargeModel && (countryId === "" ? c.countryId === null : c.countryId === countryId),
  );

  return (
    <section className="rounded-2xl border border-line bg-white">
      <div className="border-b border-line px-5 py-3.5">
        <h2 className="text-[15px] font-semibold text-ink">Add a rate</h2>
        <p className="mt-0.5 text-xs text-muted">
          Pick “Global default” or a country, then the charge model. Enter rates in major units (e.g. 5.00) — they are
          stored and charged as exact minor units.
        </p>
      </div>
      <form action={formAction} className="flex flex-wrap items-end gap-3 p-5">
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Market</span>
          <select
            name="countryId"
            value={countryId}
            onChange={(e) => {
              setCountryId(e.target.value);
              setCurrencyTouched(false);
            }}
            className="mt-1 block w-56 rounded-lg border border-line bg-white px-2.5 py-2 text-sm text-ink outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
          >
            <option value="">Global default</option>
            {countries.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Charge model</span>
          <select
            name="chargeModel"
            value={chargeModel}
            onChange={(e) => setChargeModel(e.target.value as ChargeModel)}
            className="mt-1 block w-44 rounded-lg border border-line bg-white px-2.5 py-2 text-sm text-ink outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
          >
            {MODELS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label} — {m.unit}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Currency</span>
          <input
            name="currencyCode"
            value={effectiveCurrency}
            onChange={(e) => {
              setCurrency(e.target.value.toUpperCase().slice(0, 3));
              setCurrencyTouched(true);
            }}
            placeholder="GBP"
            required
            maxLength={3}
            aria-invalid={Boolean(state.currencyError)}
            className="mt-1 block w-24 rounded-lg border border-line px-2.5 py-2 text-sm uppercase text-ink outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
          />
        </label>

        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Rate</span>
          <input
            name="rate"
            type="text"
            inputMode="decimal"
            placeholder="5.00"
            required
            aria-invalid={Boolean(state.rateError)}
            className="mt-1 block w-32 rounded-lg border border-line px-2.5 py-2 text-sm text-ink outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
          />
        </label>

        <button
          type="submit"
          disabled={pending || duplicate}
          className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? "Adding…" : "Add rate"}
        </button>

        {(state.error || state.rateError || state.currencyError || state.countryError || duplicate) && (
          <p role="alert" className="w-full text-xs font-medium text-rose-700">
            {duplicate
              ? "That market already has a rate for this charge model — edit the existing row below."
              : state.rateError ?? state.currencyError ?? state.countryError ?? state.error}
          </p>
        )}
      </form>
    </section>
  );
}
