"use client";

import { useState, useTransition } from "react";
import { saveProfile } from "@/app/business/[account]/directory/actions";
import { MAX_PHOTOS, PROFILE_AUDIENCES, type ProfileDraft } from "@/lib/business/profile-input";
import type { Place } from "@/lib/business/types";
import { PhotoField } from "./photo-field";
import { Card, Choices, Field, INPUT, Notice, PRIMARY, SECONDARY, SELECT, Tick } from "./ui";

/** Creates or changes a directory profile. What is typed is checked and saved by `saveProfile` on the server. */
export function ProfileForm({ account, profileId, start, urls, categories, communities, draft: isDraft }: {
  account: string;
  /** Null for a new profile. */
  profileId: string | null;
  start: ProfileDraft;
  /** Addresses of the photos that are saved already. */
  urls: Record<string, string>;
  categories: Place[];
  /** Communities to choose from, in the country of the business. */
  communities: Place[];
  /** Not published yet. */
  draft: boolean;
}) {
  const [draft, setDraft] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<Record<string, boolean>>({});
  const [saving, startSaving] = useTransition();

  const set = (change: Partial<ProfileDraft>) => setDraft((d) => ({ ...d, ...change }));
  const audiences = PROFILE_AUDIENCES.filter((a) => a.value === "COUNTRY" || a.value === start.audience || communities.length > 0);
  const disabled = saving || Object.values(adding).some(Boolean);

  function save(publish: boolean) {
    setError(null);
    startSaving(async () => {
      const result = await saveProfile({ account, profileId }, draft, publish);
      // Nothing comes back when it worked: the server opens the profile.
      if (result?.error) startSaving(() => setError(result.error ?? null));
    });
  }

  const picture = (key: "logo" | "cover", label: string, detail: string) => (
    <div role="group" aria-label={label} className="flex min-w-0 flex-col gap-1.5">
      <p className="text-sm font-medium text-ink-soft">{label}</p>
      <PhotoField
        photos={draft[key] ? [draft[key]] : []}
        urls={urls}
        max={1}
        purpose="business"
        disabled={saving}
        onChange={(change) => setDraft((d) => ({ ...d, [key]: change(d[key] ? [d[key]] : [])[0] ?? "" }))}
        onBusy={(busy) => setAdding((a) => ({ ...a, [key]: busy }))}
      />
      <p className="text-[13px] leading-[18px] text-muted">{detail}</p>
    </div>
  );

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save(false);
      }}
    >
      <Card title="Basics">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Business name">
            <input value={draft.name} onChange={(e) => set({ name: e.target.value })} required maxLength={180} className={INPUT} />
          </Field>
          <Field label="Category">
            <select value={draft.categoryId} onChange={(e) => set({ categoryId: e.target.value })} required className={SELECT}>
              <option value="">Choose a category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </Field>
          <Field label="What you offer" wide>
            <textarea value={draft.description} onChange={(e) => set({ description: e.target.value })} required rows={6} maxLength={8000} className={`${INPUT} py-2.5`} />
          </Field>
        </div>
      </Card>

      <Card title="Contact">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Field label="Phone, optional">
            <input type="tel" value={draft.phone} onChange={(e) => set({ phone: e.target.value })} maxLength={26} placeholder="+44 20 7946 0000" className={INPUT} />
          </Field>
          <Field label="Email, optional">
            <input type="email" value={draft.email} onChange={(e) => set({ email: e.target.value })} maxLength={320} placeholder="hello@example.com" className={INPUT} />
          </Field>
          <Field label="Website, optional">
            <input inputMode="url" value={draft.website} onChange={(e) => set({ website: e.target.value })} maxLength={2000} autoCapitalize="none" spellCheck={false} placeholder="example.com" className={INPUT} />
          </Field>
        </div>
        <p className="mt-3 text-[13px] leading-[18px] text-muted">Everyone who can see the profile sees these. People can always message you in the app.</p>
      </Card>

      <Card title="Photos">
        <div className="flex flex-col gap-5">
          <div className="grid gap-5 sm:grid-cols-2">
            {picture("logo", "Logo", "Shown as a square next to your name.")}
            {picture("cover", "Cover", "The wide picture at the top of your profile.")}
          </div>
          <div role="group" aria-label="More photos" className="flex flex-col gap-1.5">
            <p className="text-sm font-medium text-ink-soft">More photos</p>
            <PhotoField
              photos={draft.photos}
              urls={urls}
              max={MAX_PHOTOS - 2}
              purpose="business"
              lead={false}
              disabled={saving}
              onChange={(change) => setDraft((d) => ({ ...d, photos: change(d.photos) }))}
              onBusy={(busy) => setAdding((a) => ({ ...a, photos: busy }))}
            />
          </div>
        </div>
      </Card>

      <Card title="Who can see it">
        <div className="flex flex-col gap-4">
          {audiences.length > 1 ? (
            <Choices legend="People who find this profile in the app" name="audience" options={audiences} wide value={draft.audience} onChange={(audience) => set({ audience })} />
          ) : (
            <p className="text-sm leading-[22px] text-ink-soft">
              Everyone in the country can find it in the app. Once you belong to a community there, you can show it to members only.
            </p>
          )}
          {draft.audience === "COMMUNITY" && (
            <div className="sm:max-w-sm">
              <Field label="Community">
                <select value={draft.communityId} onChange={(e) => set({ communityId: e.target.value })} required className={SELECT}>
                  <option value="">Choose a community</option>
                  {communities.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </Field>
            </div>
          )}
          {draft.audience === "SELECTED_COMMUNITIES" && (
            <fieldset className="rounded-[10px] border border-line px-3.5 py-1.5">
              <legend className="px-1 text-sm font-medium text-ink-soft">Communities</legend>
              {communities.map((c) => (
                <Tick
                  key={c.id}
                  label={c.name}
                  checked={draft.communityIds.includes(c.id)}
                  onChange={(on) => set({ communityIds: on ? [...draft.communityIds, c.id] : draft.communityIds.filter((id) => id !== c.id) })}
                />
              ))}
            </fieldset>
          )}
          {draft.audience !== "COUNTRY" && <p className="text-[13px] leading-[18px] text-muted">Only a profile that everyone in the country can see can be advertised.</p>}
        </div>
      </Card>

      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        {isDraft && (
          <button
            type="button"
            disabled={disabled}
            onClick={(e) => {
              if (e.currentTarget.form?.reportValidity()) save(true);
            }}
            className={PRIMARY}
          >
            {saving ? "Saving…" : profileId ? "Save and publish" : "Publish profile"}
          </button>
        )}
        <button type="submit" disabled={disabled} className={isDraft ? SECONDARY : PRIMARY}>
          {saving ? "Saving…" : profileId ? "Save changes" : "Save as draft"}
        </button>
      </div>
      {!profileId && (
        <p className="text-[13px] leading-5 text-muted">You add your address and opening hours next. A draft stays hidden until you publish it.</p>
      )}
    </form>
  );
}
