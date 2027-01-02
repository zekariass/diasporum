"use client";

import { useState, useTransition } from "react";
import { saveLocation } from "@/app/business/[account]/directory/actions";
import { zoneName } from "@/lib/business/event-time";
import { WEEKDAYS, type DayDraft, type LocationDraft } from "@/lib/business/location-input";
import { Card, Field, INPUT, Notice, PRIMARY, SELECT, Tick } from "./ui";

/** Adds or changes a place of a directory profile. What is typed is checked and saved by `saveLocation` on the server. */
export function LocationForm({ account, profileId, locationId, start, zones }: {
  account: string;
  profileId: string;
  /** Null for a new location. */
  locationId: string | null;
  start: LocationDraft;
  zones: string[];
}) {
  const [draft, setDraft] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const set = (change: Partial<LocationDraft>) => setDraft((d) => ({ ...d, ...change }));
  const setDay = (index: number, change: Partial<DayDraft>) =>
    setDraft((d) => ({ ...d, days: d.days.map((day, i) => (i === index ? { ...day, ...change } : day)) }));
  const [monday] = draft.days;
  const moved = start.position !== "" && draft.position === start.position
    && (["line1", "city", "postalCode"] as const).some((key) => draft[key].trim() !== start[key]);
  const isMain = start.main && start.visible;

  function save() {
    setError(null);
    startSaving(async () => {
      const result = await saveLocation({ account, profileId, locationId }, draft);
      // Nothing comes back when it worked: the server opens the profile.
      if (result?.error) startSaving(() => setError(result.error ?? null));
    });
  }

  const text = (key: "name" | "phone" | "line1" | "line2" | "city" | "region" | "postalCode" | "shownAs", label: string, max: number, more: { wide?: boolean; type?: string; placeholder?: string } = {}) => (
    <Field label={label} wide={more.wide}>
      <input type={more.type} value={draft[key]} onChange={(e) => set({ [key]: e.target.value })} maxLength={max} placeholder={more.placeholder} className={INPUT} />
    </Field>
  );

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Card title="Address">
        <div className="grid gap-4 sm:grid-cols-2">
          {text("name", "Name of this location, optional", 200, { placeholder: "Main shop" })}
          {text("phone", "Phone for this location, optional", 26, { type: "tel" })}
          {text("line1", "Street and number", 240)}
          {text("line2", "Floor, unit or building, optional", 240)}
          {text("city", "City", 120)}
          {text("postalCode", "Postcode", 40)}
          {text("region", "Region or state, optional", 120)}
          <Field label="Map position, optional">
            <input value={draft.position} onChange={(e) => set({ position: e.target.value })} maxLength={60} autoComplete="off" placeholder="51.5072, -0.1276" className={INPUT} />
          </Field>
          {text("shownAs", "Address as people see it, if it should read differently", 1000, { wide: true })}
        </div>
        <p className="mt-3 text-[13px] leading-[18px] text-muted">
          The map position lets people find you under Nearest. In Google Maps on a computer, right-click your place and click the two numbers to copy them.
        </p>
        {moved && <div className="mt-3"><Notice tone="amber">The address changed, but the map position still points to the old place. Change it too, or empty it.</Notice></div>}
      </Card>

      <Card title="Opening hours">
        <Tick label="Show opening hours" checked={draft.withHours} onChange={(withHours) => set({ withHours })} />
        {draft.withHours && (
          <div className="mt-2 flex flex-col gap-4">
            <ul className="divide-y divide-line border-y border-line">
              {WEEKDAYS.map((name, i) => {
                const day = draft.days[i];
                const clock = (key: "from" | "to", label: string) => (
                  <input type="time" aria-label={label} value={day[key]} onChange={(e) => setDay(i, { [key]: e.target.value })} required className={`${INPUT.replace("block", "flex items-center").replace("w-full", "w-[7.5rem]").replace("px-3.5", "px-2.5")}`} />
                );
                return (
                  <li key={name} className="flex min-h-[61px] flex-wrap items-center gap-x-4 gap-y-1 py-2">
                    <label className="flex min-h-11 w-32 cursor-pointer items-center gap-3 text-sm font-semibold text-ink">
                      <input type="checkbox" checked={day.open} onChange={(e) => setDay(i, { open: e.target.checked })} className="size-4 shrink-0 accent-brand-600" />
                      {name}
                    </label>
                    {day.open ? (
                      <span className="flex items-center gap-2 text-sm text-ink-soft">
                        {clock("from", `${name}, opens`)} to {clock("to", `${name}, closes`)}
                      </span>
                    ) : <span className="text-sm text-muted">Closed</span>}
                  </li>
                );
              })}
            </ul>
            {monday.open && (
              <button
                type="button"
                onClick={() => set({ days: draft.days.map((d) => (d.open ? { ...d, from: monday.from, to: monday.to } : d)) })}
                className="inline-flex min-h-11 items-center self-start text-sm font-semibold text-brand-700 hover:underline"
              >
                Use Monday&apos;s hours for every open day
              </button>
            )}
            <div className="sm:max-w-sm">
              <Field label="Timezone of these hours">
                <select value={draft.timezone} onChange={(e) => set({ timezone: e.target.value })} className={SELECT}>
                  {zones.map((z) => (
                    <option key={z} value={z}>{z.includes("/") ? `${zoneName(z)} (${z.slice(0, z.indexOf("/"))})` : z}</option>
                  ))}
                </select>
              </Field>
            </div>
            <p className="text-[13px] leading-[18px] text-muted">If you close after midnight, give that time: 18:00 to 02:00 ends the next morning.</p>
          </div>
        )}
      </Card>

      <Card title="On your profile">
        <Tick
          label="Show this location"
          detail={draft.visible ? undefined : isMain ? "Hidden. Another location becomes the main one." : "Hidden. Only your team sees it here."}
          checked={draft.visible}
          onChange={(visible) => set({ visible, main: visible && (draft.main || start.main) })}
        />
        <Tick
          label="Main location"
          detail={isMain && draft.visible
            ? "To change it, open another location and make that one the main one."
            : "Shown first, and its city appears on your profile. Your first location is the main one by itself."}
          checked={draft.main}
          disabled={!draft.visible || isMain}
          onChange={(main) => set({ main })}
        />
      </Card>

      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <button type="submit" disabled={saving} className={`self-start ${PRIMARY}`}>
        {saving ? "Saving…" : locationId ? "Save changes" : "Add location"}
      </button>
    </form>
  );
}
