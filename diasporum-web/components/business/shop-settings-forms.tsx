"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { saveArea, saveCommunities, saveDetails, saveDispatch, saveMethod, saveRule, type ShopTarget } from "@/app/business/[account]/products/settings/actions";
import type { ActionState } from "./action-form";
import { plural } from "@/lib/business/format";
import {
  MAX_SHOP_COMMUNITIES, MAX_SHOP_PHOTOS, METHOD_KINDS, methodAsks, needsReview, toggleCommunity,
  type AreaDraft, type CommunitiesDraft, type CommunityChoice, type DispatchDraft, type MethodDraft, type ShopDraft,
} from "@/lib/business/shop-settings";
import type { Place } from "@/lib/business/types";
import { PhotoField } from "./photo-field";
import { Card, Choices, Field, INPUT, Notice, PRIMARY, SECONDARY, SELECT, Tick } from "./ui";
import { useChange } from "./use-change";

/* The forms of the shop settings. What is typed is checked and saved on the server, which then opens the settings page. */

function SettingForm({ save, label = "Save changes", back, disabled = false, children }: {
  save: () => Promise<ActionState>;
  label?: string;
  back: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  const { error, busy, run } = useChange();
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        run(save);
      }}
    >
      {children}
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || disabled} className={PRIMARY}>{busy ? "Saving…" : label}</button>
        <Link href={back} className={SECONDARY}>Cancel</Link>
      </div>
    </form>
  );
}

const Hint = ({ children }: { children: ReactNode }) => <p className="mt-3 text-[13px] leading-[18px] text-muted">{children}</p>;

/** Name, description, logo, cover and photos. */
export function ShopDetailsForm({ target, start, urls, open, back }: {
  target: ShopTarget;
  start: ShopDraft;
  urls: Record<string, string>;
  /** Buyers can see the shop now. */
  open: boolean;
  back: string;
}) {
  const [draft, setDraft] = useState(start);
  const [uploading, setUploading] = useState<Record<string, boolean>>({});
  const set = (change: Partial<ShopDraft>) => setDraft((d) => ({ ...d, ...change }));
  const single = (key: "logo" | "cover", title: string, hint: string) => (
    <Card title={title}>
      <PhotoField
        photos={draft[key] ? [draft[key]] : []}
        urls={urls}
        max={1}
        purpose="shop"
        disabled={false}
        onChange={(change) => setDraft((d) => ({ ...d, [key]: change(d[key] ? [d[key]] : [])[0] ?? "" }))}
        onBusy={(busy) => setUploading((all) => ({ ...all, [key]: busy }))}
      />
      <Hint>{hint}</Hint>
    </Card>
  );
  return (
    <SettingForm save={() => saveDetails(target, draft)} back={back} disabled={Object.values(uploading).some(Boolean)}>
      <Card title="Name and description">
        <div className="grid gap-4">
          <Field label="Shop name">
            <input value={draft.name} onChange={(e) => set({ name: e.target.value })} required maxLength={160} className={INPUT} />
          </Field>
          <Field label="Description, optional">
            <textarea value={draft.description} onChange={(e) => set({ description: e.target.value })} rows={6} maxLength={4000} className={`${INPUT} py-2.5`} />
          </Field>
        </div>
      </Card>
      <div className="grid gap-5 sm:grid-cols-2">
        {single("logo", "Logo", "A square picture works best.")}
        {single("cover", "Cover", "A wide picture, shown at the top of your shop.")}
      </div>
      <Card title="Photos" aside={<span className="text-[13px] text-muted">{draft.photos.length} of {MAX_SHOP_PHOTOS}</span>}>
        <PhotoField
          photos={draft.photos}
          urls={urls}
          max={MAX_SHOP_PHOTOS}
          purpose="shop"
          lead={false}
          disabled={false}
          onChange={(change) => setDraft((d) => ({ ...d, photos: change(d.photos) }))}
          onBusy={(busy) => setUploading((all) => ({ ...all, photos: busy }))}
        />
      </Card>
      {open && needsReview(draft, start) && (
        <Notice tone="amber" role="status">Dyaspor checks these changes first. Once you save, buyers can&apos;t see your shop until it is approved again.</Notice>
      )}
    </SettingForm>
  );
}

/** Where parcels leave from, how soon, and the usual parcel. */
export function DispatchForm({ target, start, countries, back }: { target: ShopTarget; start: DispatchDraft; countries: Place[]; back: string }) {
  const [draft, setDraft] = useState(start);
  const set = (change: Partial<DispatchDraft>) => setDraft((d) => ({ ...d, ...change }));
  const text = (key: Exclude<keyof DispatchDraft, "showTown">, label: string, max: number, more: { required?: boolean; inputMode?: "numeric" | "decimal" } = {}) => (
    <Field label={label}>
      <input value={draft[key]} onChange={(e) => set({ [key]: e.target.value })} maxLength={max} {...more} className={INPUT} />
    </Field>
  );
  return (
    <SettingForm save={() => saveDispatch(target, draft)} back={back}>
      <Card title="Address">
        <div className="grid gap-4 sm:grid-cols-2">
          {text("line1", "Street and number", 240, { required: true })}
          {text("line2", "Floor, unit or building, optional", 240)}
          {text("city", "Town or city", 120, { required: true })}
          {text("postalCode", "Postcode, optional", 40)}
          {text("region", "Region or state, optional", 120)}
          <Field label="Country">
            <select value={draft.countryId} onChange={(e) => set({ countryId: e.target.value })} required className={SELECT}>
              <option value="">Choose a country</option>
              {countries.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        </div>
        <div className="mt-3">
          <Tick
            label="Show the town on your product pages"
            detail="Buyers see only the town there, not the street."
            checked={draft.showTown}
            onChange={(showTown) => set({ showTown })}
          />
        </div>
      </Card>
      <Card title="Time to send an order">
        <div className="grid gap-4 sm:grid-cols-2">
          {text("minDays", "Shortest, in days", 2, { required: true, inputMode: "numeric" })}
          {text("maxDays", "Longest, in days", 2, { required: true, inputMode: "numeric" })}
        </div>
        <Hint>From the order until you hand over the parcel. Use 0 for the same day.</Hint>
      </Card>
      <Card title="Usual parcel, optional">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {text("weight", "Weight, kg", 8, { inputMode: "decimal" })}
          {text("length", "Length, cm", 8, { inputMode: "decimal" })}
          {text("width", "Width, cm", 8, { inputMode: "decimal" })}
          {text("height", "Height, cm", 8, { inputMode: "decimal" })}
        </div>
        <Hint>Used for products without a weight or size of their own, when delivery is priced by weight or by a delivery company.</Hint>
      </Card>
    </SettingForm>
  );
}

/** A group of countries that share their ways to deliver. */
export function AreaForm({ target, zoneId, start, countries, back }: {
  target: ShopTarget;
  /** Null for a new area. */
  zoneId: string | null;
  start: AreaDraft;
  countries: Place[];
  back: string;
}) {
  const [name, setName] = useState(start.name);
  const [chosen, setChosen] = useState(() => new Set(start.countryIds));
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const found = countries.filter((c) => c.name.toLowerCase().includes(q));
  const allFound = found.length > 0 && found.every((c) => chosen.has(c.id));
  const choose = (places: Place[], on: boolean) => setChosen((now) => {
    const next = new Set(now);
    for (const { id } of places) {
      if (on) next.add(id);
      else next.delete(id);
    }
    return next;
  });
  return (
    <SettingForm save={() => saveArea(target, zoneId, { name, countryIds: [...chosen] })} label={zoneId ? "Save changes" : "Add area"} back={back}>
      <Card title="Area">
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} placeholder="Home, Europe, Everywhere else" className={INPUT} />
        </Field>
      </Card>
      <Card title="Countries" aside={<span aria-live="polite" className="text-[13px] text-muted">{plural(chosen.size, "country", "countries")} chosen</span>}>
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            // Enter would send the whole form.
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            aria-label="Search countries"
            placeholder="Search countries"
            className={`${INPUT} min-w-0 flex-[1_1_200px] sm:max-w-sm`}
          />
          <button type="button" disabled={found.length === 0} onClick={() => choose(found, !allFound)} className={SECONDARY}>
            {allFound ? "Clear" : "Choose"} {q ? "these" : "all"}
          </button>
        </div>
        {found.length === 0 ? <p className="mt-3 text-sm text-muted">No country matches.</p> : (
          <ul className="mt-3 grid max-h-96 gap-x-6 overflow-y-auto border-t border-line sm:grid-cols-2 lg:grid-cols-3">
            {found.map((c) => (
              <li key={c.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink">
                  <input type="checkbox" checked={chosen.has(c.id)} onChange={(e) => choose([c], e.target.checked)} className="size-4 shrink-0 accent-brand-600" />
                  {c.name}
                </label>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </SettingForm>
  );
}

/** One way to deliver to an area, and what it costs. */
export function MethodForm({ target, zoneId, methodId, start, currency, livePrices, back }: {
  target: ShopTarget;
  zoneId: string;
  /** Null for a new one. */
  methodId: string | null;
  start: MethodDraft;
  currency: string;
  /** Delivery companies can give prices here. */
  livePrices: boolean;
  back: string;
}) {
  const [draft, setDraft] = useState(start);
  const set = (change: Partial<MethodDraft>) => setDraft((d) => ({ ...d, ...change }));
  const asks = methodAsks(draft.kind);
  const text = (key: keyof MethodDraft, label: string, max: number, more: { required?: boolean; inputMode?: "numeric" | "decimal"; placeholder?: string } = {}) => (
    <Field label={label}>
      <input value={draft[key]} onChange={(e) => set({ [key]: e.target.value })} maxLength={max} autoComplete="off" {...more} className={INPUT} />
    </Field>
  );
  const amount = { required: true, inputMode: "decimal" } as const;
  return (
    <SettingForm save={() => saveMethod(target, zoneId, methodId, draft)} label={methodId ? "Save changes" : "Add delivery"} back={back}>
      <Card title="Delivery">
        <div className="flex flex-col gap-5">
          {text("name", "Name buyers see", 120, { required: true, placeholder: "Standard delivery" })}
          <Choices
            legend="What it costs"
            name="kind"
            options={METHOD_KINDS.filter((k) => k.value !== "SHIPPO_CALCULATED" || livePrices || start.kind === k.value)}
            value={draft.kind}
            wide
            onChange={(kind) => set({ kind })}
          />
          {asks.price && (
            <div className="grid gap-4 sm:grid-cols-2">
              {text("price", `${asks.perKg ? "Start price" : asks.freeFrom ? "Price below that amount" : "Price"}, in ${currency}`, 14, amount)}
              {asks.perKg && text("perKg", `For each kilogram begun, in ${currency}`, 14, amount)}
              {asks.perKg && text("heaviest", "Heaviest order, in kg, optional", 8, { inputMode: "decimal", placeholder: "No limit" })}
              {asks.freeFrom && text("freeFrom", `Free from, in ${currency}`, 14, amount)}
            </div>
          )}
        </div>
      </Card>
      {asks.days && (
        <Card title="Time on the way, optional">
          <div className="grid gap-4 sm:grid-cols-2">
            {text("minDays", "Shortest, in days", 3, { inputMode: "numeric" })}
            {text("maxDays", "Longest, in days", 3, { inputMode: "numeric" })}
          </div>
          <Hint>From when you send the parcel until it arrives.</Hint>
        </Card>
      )}
    </SettingForm>
  );
}

/** One of the texts buyers can read before they order. */
export function RuleForm({ target, slug, label, start, back }: { target: ShopTarget; slug: string; label: string; start: string; back: string }) {
  const [text, setText] = useState(start);
  return (
    <SettingForm save={() => saveRule(target, slug, text)} back={back} disabled={text.trim() === ""}>
      <Card title="What buyers read">
        <textarea value={text} onChange={(e) => setText(e.target.value)} aria-label={label} required rows={14} maxLength={20_000} className={`${INPUT} py-2.5`} />
        <Hint>Orders already placed keep the rules they were placed under.</Hint>
      </Card>
    </SettingForm>
  );
}

/** The communities whose members find the shop, and the one it calls home. */
export function ShopCommunitiesForm({ target, start, choices, back }: {
  target: ShopTarget;
  start: CommunitiesDraft;
  choices: CommunityChoice[];
  back: string;
}) {
  const [draft, setDraft] = useState(start);
  const full = draft.chosen.length >= MAX_SHOP_COMMUNITIES;
  const homes = choices.filter((c) => c.canBeHome && draft.chosen.includes(c.id));
  return (
    <SettingForm save={() => saveCommunities(target, draft)} back={back}>
      <Card title="Show your shop in" aside={<span className="text-[13px] text-muted">{draft.chosen.length} of {MAX_SHOP_COMMUNITIES}</span>}>
        <p className="mb-2 text-sm leading-[22px] text-ink-soft">
          Buyers can choose to see only the shops of one community. Yours comes up in the ones you tick. Everyone else can still find it and order from it.
        </p>
        <div className="grid gap-x-6 sm:grid-cols-2">
          {choices.map((c) => {
            const on = draft.chosen.includes(c.id);
            return (
              <Tick
                key={c.id}
                label={c.name}
                detail={c.blocked === "PREMIUM" ? "Needs Premium" : c.member ? undefined : "You aren't a member. Your shop stays in it until you take it away."}
                checked={on}
                disabled={!on && (full || c.blocked !== null)}
                onChange={(next) => setDraft((d) => toggleCommunity(d, c.id, next))}
              />
            );
          })}
        </div>
        {choices.some((c) => c.blocked === "PREMIUM") && (
          <Hint>Your own home community is free. With Premium you can add the other communities you belong to. You can get it in the Dyaspor app, under Settings, Premium.</Hint>
        )}
        {full && <Hint>That is the most a shop can have. Take one away to add another.</Hint>}
      </Card>
      <Card title="Home community of your shop">
        <Field label="Shown first on your shop page">
          <select value={draft.home} onChange={(e) => setDraft((d) => ({ ...d, home: e.target.value }))} className={SELECT}>
            <option value="">None</option>
            {homes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        {homes.length === 0 && (
          <Hint>{choices.some((c) => c.member && !c.canBeHome) ? "Tick your own home community first. With Premium it can be any you belong to." : "Tick a community you belong to first."}</Hint>
        )}
      </Card>
    </SettingForm>
  );
}
