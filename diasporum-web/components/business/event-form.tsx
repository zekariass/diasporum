"use client";

import { useState, useTransition } from "react";
import { saveEvent } from "@/app/business/[account]/events/actions";
import { AUDIENCES, type EventDraft, type EventMode } from "@/lib/business/event-input";
import { zoneName } from "@/lib/business/event-time";
import type { EventCategory, MyCommunity } from "@/lib/business/types";
import { PhotoField } from "./photo-field";
import { Card, Choices, DATE, Field, INPUT, Notice, PRIMARY, SECONDARY, SELECT, Tick } from "./ui";

const MODES = [
  { value: "IN_PERSON", label: "In person", detail: "People come to a place." },
  { value: "ONLINE_EXTERNAL", label: "Online", detail: "People join with a link, such as Zoom or YouTube." },
] as const;

/** Creates or changes an event. What is typed is checked and saved by `saveEvent` on the server. */
export function EventForm({ account, eventId, start, coverUrl, communities, categories, zones, state }: {
  account: string;
  /** Null for a new event. */
  eventId: string | null;
  start: EventDraft;
  coverUrl: string | null;
  communities: MyCommunity[];
  categories: EventCategory[];
  zones: string[];
  state: "draft" | "published" | "started";
}) {
  const [draft, setDraft] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [photosBusy, setPhotosBusy] = useState(false);
  const [saving, startSaving] = useTransition();

  const set = (change: Partial<EventDraft>) => setDraft((d) => ({ ...d, ...change }));
  const organiser = communities.find((c) => c.communityId === draft.communityId);
  const others = communities.filter((c) => c.communityId !== draft.communityId);
  const offered = eventId ? categories : categories.filter((c) => !c.countryId || c.countryId === organiser?.destinationCountryId);
  const audiences = AUDIENCES.filter((a) => a.value !== "SELECTED_COMMUNITIES" || others.length > 0 || draft.audience === a.value);
  const fixed = state === "started";
  const disabled = saving || photosBusy;

  function save(publish: boolean) {
    setError(null);
    startSaving(async () => {
      const result = await saveEvent({ account, eventId }, draft, publish);
      // Nothing comes back when it worked: the server opens the saved event.
      if (result?.error) startSaving(() => setError(result.error ?? null));
    });
  }

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save(false);
      }}
    >
      <Card title="Details">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" wide>
            <input value={draft.title} onChange={(e) => set({ title: e.target.value })} required maxLength={200} className={INPUT} />
          </Field>
          <Field label="Description" wide>
            <textarea value={draft.description} onChange={(e) => set({ description: e.target.value })} required rows={6} maxLength={12_000} className={`${INPUT} py-2.5`} />
          </Field>
          {!eventId && communities.length > 1 && (
            <Field label="Organised in">
              <select
                value={draft.communityId}
                onChange={(e) => {
                  const country = communities.find((c) => c.communityId === e.target.value)?.destinationCountryId;
                  const kept = categories.some((c) => c.id === draft.categoryId && (!c.countryId || c.countryId === country));
                  set({ communityId: e.target.value, categoryId: kept ? draft.categoryId : "" });
                }}
                className={SELECT}
              >
                {communities.map((c) => (
                  <option key={c.communityId} value={c.communityId}>{c.communityName}</option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Category">
            <select value={draft.categoryId} onChange={(e) => set({ categoryId: e.target.value })} required disabled={fixed} className={SELECT}>
              <option value="">Choose a category</option>
              {offered.map((c) => (
                <option key={c.id} value={c.id}>{c.displayName}</option>
              ))}
            </select>
          </Field>
        </div>
        <div className="mt-4 flex flex-col gap-1.5">
          <p className="text-sm font-medium text-ink-soft">Cover photo, optional</p>
          <PhotoField
            photos={draft.cover ? [draft.cover] : []}
            urls={start.cover && coverUrl ? { [start.cover]: coverUrl } : {}}
            max={1}
            purpose="event"
            disabled={saving}
            onChange={(change) => setDraft((d) => ({ ...d, cover: change(d.cover ? [d.cover] : [])[0] ?? "" }))}
            onBusy={setPhotosBusy}
          />
        </div>
      </Card>

      <Card title="When and where">
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Field label="Starts">
              <input type="datetime-local" value={draft.starts} onChange={(e) => set({ starts: e.target.value })} required disabled={fixed} className={DATE} />
            </Field>
            <Field label="Ends, optional">
              <input type="datetime-local" value={draft.ends} onChange={(e) => set({ ends: e.target.value })} disabled={fixed} className={DATE} />
            </Field>
            <Field label="Timezone of these times">
              <select value={draft.timezone} onChange={(e) => set({ timezone: e.target.value })} disabled={fixed} className={SELECT}>
                {zones.map((z) => (
                  <option key={z} value={z}>{z.includes("/") ? `${zoneName(z)} (${z.slice(0, z.indexOf("/"))})` : z}</option>
                ))}
              </select>
            </Field>
          </div>
          <Choices legend="How people take part" name="mode" options={MODES} wide value={draft.mode} disabled={fixed} onChange={(mode) => set({ mode: mode as EventMode })} />
          {draft.mode === "IN_PERSON" ? (
            <Field label="Place, with the address">
              <input value={draft.place} onChange={(e) => set({ place: e.target.value })} required disabled={fixed} maxLength={200} className={INPUT} />
            </Field>
          ) : (
            <Field label="Link to join">
              <input type="url" value={draft.link} onChange={(e) => set({ link: e.target.value })} required disabled={fixed} maxLength={2000} placeholder="https://" className={INPUT} />
            </Field>
          )}
        </div>
      </Card>

      <Card title="Who can come">
        <div className="flex flex-col gap-4">
          <Choices
            legend={organiser ? `Who can see it. ${organiser.communityName} organises it.` : "Who can see it"}
            name="audience"
            options={audiences}
            wide
            value={draft.audience}
            disabled={fixed}
            onChange={(audience) => set({ audience })}
          />
          {draft.audience === "SELECTED_COMMUNITIES" && (
            <fieldset disabled={fixed} className="rounded-[10px] border border-line px-3.5 py-1.5">
              <legend className="px-1 text-sm font-medium text-ink-soft">Communities</legend>
              {others.map((c) => (
                <Tick
                  key={c.communityId}
                  label={c.communityName}
                  checked={draft.communityIds.includes(c.communityId)}
                  disabled={fixed}
                  onChange={(on) => set({ communityIds: on ? [...draft.communityIds, c.communityId] : draft.communityIds.filter((id) => id !== c.communityId) })}
                />
              ))}
            </fieldset>
          )}
          {draft.audience === "COUNTRY" && (
            <Tick
              label="Also show it on the Diasporum website"
              detail="Anyone can see it there, without an account."
              checked={draft.onWebsite}
              disabled={fixed}
              onChange={(onWebsite) => set({ onWebsite })}
            />
          )}
          <div className="sm:max-w-sm">
            <Field label="Most people who can say they're going, optional">
              <input value={draft.capacity} onChange={(e) => set({ capacity: e.target.value })} inputMode="numeric" autoComplete="off" placeholder="No limit" className={INPUT} />
            </Field>
          </div>
        </div>
      </Card>

      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        {state === "draft" && (
          <button
            type="button"
            disabled={disabled}
            onClick={(e) => {
              if (e.currentTarget.form?.reportValidity()) save(true);
            }}
            className={PRIMARY}
          >
            {saving ? "Saving…" : eventId ? "Save and publish" : "Publish event"}
          </button>
        )}
        <button type="submit" disabled={disabled} className={state === "draft" ? SECONDARY : PRIMARY}>
          {saving ? "Saving…" : eventId ? "Save changes" : "Save as draft"}
        </button>
      </div>
      {state === "draft" && (
        <p className="text-[13px] leading-5 text-muted">
          Only your team sees a draft. To sell tickets, save a draft, set up the tickets, and publish it then. Once published, people can say they&apos;re
          going straight away.
        </p>
      )}
    </form>
  );
}
