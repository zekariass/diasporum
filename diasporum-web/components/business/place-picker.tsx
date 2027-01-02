"use client";

import { useRef, useState } from "react";
import { findCommunities } from "@/app/business/[account]/ads/actions";
import { MAX_PLACES, type AdAudience } from "@/lib/business/ad-input";
import type { Place } from "@/lib/business/types";
import { INPUT, SELECT } from "./ui";

/** Chooses countries from a list, or communities by searching for them. */
export function PlacePicker({ audience, chosen, countries, suggestions, disabled, onChange }: {
  audience: AdAudience;
  chosen: Place[];
  countries: Place[];
  /** Communities offered before anything is typed: the person's own. */
  suggestions: Place[];
  disabled: boolean;
  onChange: (chosen: Place[]) => void;
}) {
  const full = chosen.length >= MAX_PLACES;
  const isChosen = (id: string) => chosen.some((p) => p.id === id);
  const add = (place: Place) => {
    if (!isChosen(place.id) && !full) onChange([...chosen, place]);
  };
  const what = audience === "COMMUNITY" ? "community" : "country";
  return (
    <div className="flex flex-col gap-3">
      {chosen.length > 0 && (
        <ul aria-label="Chosen" className="flex flex-wrap gap-2">
          {chosen.map((p) => (
            <li key={p.id} className="flex items-center rounded-full border border-brand-200 bg-brand-50 pl-4 text-sm font-semibold text-brand-800">
              {p.name}
              <button
                type="button"
                aria-label={`Remove ${p.name}`}
                disabled={disabled}
                onClick={() => onChange(chosen.filter((c) => c.id !== p.id))}
                className="grid size-11 place-items-center rounded-full hover:bg-brand-100"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-4" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      {full ? (
        <p className="text-sm text-muted">An ad can have up to {MAX_PLACES}.</p>
      ) : audience === "COMMUNITY" ? (
        <CommunitySearch suggestions={suggestions} isChosen={isChosen} disabled={disabled} onAdd={add} />
      ) : (
        <select
          value=""
          aria-label={`Add a ${what}`}
          disabled={disabled}
          onChange={(e) => {
            const place = countries.find((c) => c.id === e.target.value);
            if (place) add(place);
          }}
          className={`${SELECT} sm:max-w-sm`}
        >
          <option value="">{chosen.length > 0 ? "Add another country" : "Choose a country"}</option>
          {countries.filter((c) => !isChosen(c.id)).map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      )}
    </div>
  );
}

function CommunitySearch({ suggestions, isChosen, disabled, onAdd }: {
  suggestions: Place[];
  isChosen: (id: string) => boolean;
  disabled: boolean;
  onAdd: (place: Place) => void;
}) {
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<{ search: string; places: Place[] } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef("");

  function type(value: string) {
    setSearch(value);
    const q = value.trim();
    latest.current = q;
    clearTimeout(timer.current);
    if (!q) return setFound(null);
    timer.current = setTimeout(async () => {
      const places = await findCommunities(q);
      // An older, slower answer must not replace a newer one.
      if (latest.current === q) setFound({ search: q, places });
    }, 250);
  }

  const places = (found ? found.places : suggestions).filter((p) => !isChosen(p.id));
  return (
    <div className="flex flex-col gap-2 sm:max-w-sm">
      <input
        type="search"
        value={search}
        onChange={(e) => type(e.target.value)}
        // Enter would send the whole form.
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        disabled={disabled}
        aria-label="Search communities"
        placeholder="Search communities"
        maxLength={100}
        className={INPUT}
      />
      <p role="status" className="sr-only">{found ? `${found.places.length} communities found` : ""}</p>
      {places.length > 0 ? (
        <ul className="flex max-h-64 flex-col divide-y divide-line overflow-y-auto rounded-[10px] border border-line">
          {places.map((p) => (
            <li key={p.id}>
              <button type="button" disabled={disabled} onClick={() => onAdd(p)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-sm text-ink hover:bg-background">
                {p.name}
                <span className="text-[13px] font-semibold text-brand-700">Add</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        found && <p className="text-sm text-muted">{found.places.length > 0 ? "All of these are chosen." : `No community matches "${found.search}".`}</p>
      )}
    </div>
  );
}
