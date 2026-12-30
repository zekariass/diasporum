"use client";

import { useActionState, useState } from "react";
import {
  createCategoryAction,
  setCategoryActiveAction,
  updateCategoryAction,
} from "@/app/admin-console/(dashboard)/taxonomy/actions";
import { humanize } from "@/lib/ads/format";
import type { FinanceState } from "@/lib/shop-finance/state";
import type { CategoryAdminView } from "@/lib/taxonomy/types";
import { COLOR_VALUES, DESCRIPTION_MAX, ICON_KEY_MAX, MODULE_VALUES, NAME_MAX, slugify } from "@/lib/taxonomy/validate";
import { BTN_DANGER, BTN_GHOST, BTN_PRIMARY, FIELD, FormMessage } from "./finance-ui";

const MODULE_LABELS: Record<string, string> = {
  FEED: "Feed posts",
  EVENT: "Events",
  COMMUNITY_HELP: "Community help",
};

/**
 * Create (no `category`) or edit a country category. On create the slug follows the name until
 * the admin edits it; the category code is optional and can't be changed afterwards.
 */
export function CategoryForm({ countryId, category }: { countryId: string; category?: CategoryAdminView }) {
  const editing = Boolean(category);
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(
    editing ? updateCategoryAction : createCategoryAction,
    {},
  );
  const [name, setName] = useState(category?.name ?? "");
  const [slug, setSlug] = useState(category?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(editing);
  const shownSlug = slugTouched ? slug : slugify(name);

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (editing && category && shownSlug !== category.slug && !window.confirm("Change the slug? Links and filters that use the old slug stop matching.")) {
          e.preventDefault();
        }
      }}
      className="space-y-4"
    >
      <input type="hidden" name="countryId" value={countryId} />
      {category && <input type="hidden" name="id" value={category.id} />}
      <div className="flex flex-wrap items-end gap-3">
        <label className="block min-w-56 flex-1">
          <span className="text-xs font-medium text-ink-soft">Name</span>
          <input
            name="name"
            required
            maxLength={NAME_MAX}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={`${FIELD} mt-1 block w-full`}
          />
        </label>
        <label className="block min-w-48 flex-1">
          <span className="text-xs font-medium text-ink-soft">Slug</span>
          <input
            name="slug"
            required
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            value={shownSlug}
            onChange={(e) => {
              setSlug(e.target.value);
              setSlugTouched(true);
            }}
            className={`${FIELD} mt-1 block w-full font-mono`}
          />
        </label>
        {!editing && (
          <label className="block">
            <span className="text-xs font-medium text-ink-soft">Category code (optional, permanent)</span>
            <input name="categoryCode" maxLength={60} placeholder="HEALTH" className={`${FIELD} mt-1 block w-48 font-mono uppercase`} />
          </label>
        )}
      </div>
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">Description (optional)</span>
        <textarea
          name="description"
          rows={2}
          maxLength={DESCRIPTION_MAX}
          defaultValue={category?.description ?? ""}
          className={`${FIELD} mt-1 block w-full resize-y`}
        />
      </label>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Colour</span>
          <select name="colorToken" defaultValue={category?.colorToken ?? "slate"} className={`${FIELD} mt-1 block w-36`}>
            {COLOR_VALUES.map((c) => (
              <option key={c} value={c}>
                {humanize(c)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Icon key (optional)</span>
          <input name="iconKey" maxLength={ICON_KEY_MAX} defaultValue={category?.iconKey ?? ""} className={`${FIELD} mt-1 block w-44 font-mono`} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Sort order</span>
          <input name="sortOrder" type="number" min={0} defaultValue={category?.sortOrder ?? 0} className={`${FIELD} mt-1 block w-28`} />
        </label>
        <fieldset className="block">
          <legend className="text-xs font-medium text-ink-soft">Used for</legend>
          <div className="mt-2 flex flex-wrap gap-3">
            {MODULE_VALUES.map((m) => (
              <label key={m} className="flex items-center gap-1.5 text-sm text-ink-soft">
                <input type="checkbox" name="modules" value={m} defaultChecked={category ? category.modules.includes(m) : m === "FEED"} />
                {MODULE_LABELS[m]}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <FormMessage state={state} />
      <button type="submit" disabled={pending} className={BTN_PRIMARY}>
        {pending ? "Saving…" : editing ? "Save changes" : "Create category"}
      </button>
    </form>
  );
}

/** Edit toggle for one category row: the form opens under the row. */
export function CategoryEditor({ countryId, category }: { countryId: string; category: CategoryAdminView }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-3">
      <button type="button" className={BTN_GHOST} aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Close" : "Edit"}
      </button>
      {open && (
        <div className="rounded-xl border border-line bg-slate-50 p-4">
          <CategoryForm countryId={countryId} category={category} />
        </div>
      )}
    </div>
  );
}

/** Switch a category on or off. Switching off asks first: it disappears from the apps' pickers. */
export function CategoryActiveToggle({ id, name, active }: { id: string; name: string; active: boolean }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(setCategoryActiveAction, {});
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (active && !window.confirm(`Switch off "${name}"? Members can no longer pick it for new posts, events or help requests.`)) {
          e.preventDefault();
        }
      }}
      className="space-y-2"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={String(!active)} />
      <button type="submit" disabled={pending} className={active ? BTN_DANGER : BTN_PRIMARY}>
        {pending ? "Saving…" : active ? "Switch off" : "Switch on"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
