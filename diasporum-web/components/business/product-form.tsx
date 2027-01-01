"use client";

import { useState, useTransition, type ReactNode } from "react";
import { loadAttributes, saveProduct, type SaveTarget } from "@/app/business/[account]/products/actions";
import { CONDITIONS, isPlain } from "@/lib/business/labels";
import { MAX_PHOTOS, MAX_VARIANTS, blankVariant, needsNewReview, type ProductDraft, type VariantDraft } from "@/lib/business/product-input";
import type { AttributeDefinition, SellerProduct } from "@/lib/business/types";
import { PhotoField } from "./photo-field";
import { Card, INPUT, Notice, PRIMARY, SECONDARY, SELECT } from "./ui";

interface Option extends VariantDraft {
  /** Stays the same while options are added and removed. */
  key: string;
}

/** Adds or changes a product. What is typed is checked and saved by `saveProduct` on the server. */
export function ProductForm({ target, stored, start, urls, categories, startDefinitions, currency, may }: {
  target: SaveTarget;
  stored: SellerProduct | null;
  start: ProductDraft;
  urls: Record<string, string>;
  categories: { id: string; label: string }[];
  startDefinitions: AttributeDefinition[];
  currency: string;
  may: { price: boolean; publish: boolean };
}) {
  const [draft, setDraft] = useState(start);
  const [options, setOptions] = useState<Option[]>(() => start.variants.map((v, i) => ({ ...v, key: v.id ?? `start-${i}` })));
  const [added, setAdded] = useState(0);
  const [definitions, setDefinitions] = useState(startDefinitions);
  const [error, setError] = useState<string | null>(null);
  const [photosBusy, setPhotosBusy] = useState(false);
  const [saving, startSaving] = useTransition();
  const [loading, startLoading] = useTransition();

  const set = (change: Partial<ProductDraft>) => setDraft((d) => ({ ...d, ...change }));
  const setOption = (key: string, change: Partial<VariantDraft>) =>
    setOptions((all) => all.map((o) => (o.key === key ? { ...o, ...change } : o)));

  function chooseCategory(categoryId: string) {
    set({ categoryId, attributes: {} });
    setOptions((all) => all.map((o) => ({ ...o, attributes: {} })));
    setDefinitions([]);
    if (!categoryId) return;
    startLoading(async () => {
      const result = await loadAttributes(categoryId);
      startLoading(() => {
        if (result.ok) setDefinitions(result.data);
        else setError(result.error);
      });
    });
  }

  function save(publish: boolean) {
    setError(null);
    const variants = options.map(({ id, label, sku, price, compareAt, stock, attributes }) => ({ id, label, sku, price, compareAt, stock, attributes }));
    startSaving(async () => {
      const result = await saveProduct(target, { ...draft, variants }, publish);
      // Nothing comes back when it worked: the server opens the saved product.
      if (result?.error) startSaving(() => setError(result.error ?? null));
    });
  }

  const ofProduct = definitions.filter((d) => !d.variantLevel);
  const ofOption = definitions.filter((d) => d.variantLevel);
  const many = options.length > 1;
  const mayGoOnSale = may.publish && (!stored || ["DRAFT", "REJECTED", "PAUSED"].includes(stored.status));
  const disabled = saving || photosBusy || loading;

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save(false);
      }}
    >
      <Card title="Photos" aside={<span className="text-[13px] text-muted">{draft.photos.length} of {MAX_PHOTOS}</span>}>
        <PhotoField
          photos={draft.photos}
          urls={urls}
          disabled={saving}
          onChange={(change) => setDraft((d) => ({ ...d, photos: change(d.photos) }))}
          onBusy={setPhotosBusy}
        />
      </Card>

      <Card title="Details">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" wide>
            <input value={draft.name} onChange={(e) => set({ name: e.target.value })} required maxLength={240} className={INPUT} />
          </Field>
          <Field label="Description" wide>
            <textarea value={draft.description} onChange={(e) => set({ description: e.target.value })} rows={6} className={`${INPUT} py-2.5`} />
          </Field>
          <Field label="Category">
            <select value={draft.categoryId} onChange={(e) => chooseCategory(e.target.value)} required className={SELECT}>
              <option value="">Choose a category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Condition">
            <select value={draft.condition} onChange={(e) => set({ condition: e.target.value })} className={SELECT}>
              {CONDITIONS.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Brand, if it has one">
            <input value={draft.brand} onChange={(e) => set({ brand: e.target.value })} maxLength={160} className={INPUT} />
          </Field>
          <Field label="Search words, up to 10, separated by commas">
            <input value={draft.tags} onChange={(e) => set({ tags: e.target.value })} className={INPUT} />
          </Field>
          {ofProduct.map((d) => (
            <Field key={d.id} label={d.required ? d.displayName : `${d.displayName}, optional`}>
              <AttributeInput
                definition={d}
                optionValue="key"
                value={draft.attributes[d.attributeKey] ?? ""}
                onChange={(value) => set({ attributes: { ...draft.attributes, [d.attributeKey]: value } })}
              />
            </Field>
          ))}
          {loading && <p className="text-sm text-muted">Loading the details for this category…</p>}
        </div>
      </Card>

      <Card
        title={many ? "Options and prices" : "Price"}
        aside={<span className="text-[13px] text-muted">{may.price ? `Prices in ${currency}` : "Only an owner or administrator can change prices"}</span>}
        flush
      >
        <ul className="divide-y divide-line">
          {options.map((o, i) => (
            <li key={o.key} className="flex flex-col gap-4 p-5">
              {many && (
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-ink">{isPlain(o.label) ? `Option ${i + 1}` : o.label}</h3>
                  <button type="button" disabled={saving} onClick={() => setOptions((all) => all.filter((x) => x.key !== o.key))} className="min-h-11 px-1 text-[13px] font-semibold text-rose-700 hover:underline">
                    Remove<span className="sr-only"> {isPlain(o.label) ? `option ${i + 1}` : o.label}</span>
                  </button>
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {(many || !isPlain(o.label)) && (
                  <Field label="Name, such as 500 g or Large">
                    <input value={o.label} onChange={(e) => setOption(o.key, { label: e.target.value })} maxLength={160} className={INPUT} />
                  </Field>
                )}
                <Field label="Price">
                  <input value={o.price} onChange={(e) => setOption(o.key, { price: e.target.value })} inputMode="decimal" disabled={!may.price} autoComplete="off" className={INPUT} />
                </Field>
                <Field label="Price before an offer, optional">
                  <input value={o.compareAt} onChange={(e) => setOption(o.key, { compareAt: e.target.value })} inputMode="decimal" disabled={!may.price} autoComplete="off" className={INPUT} />
                </Field>
                <Field label="Your stock code, optional">
                  <input value={o.sku} onChange={(e) => setOption(o.key, { sku: e.target.value })} maxLength={100} autoComplete="off" className={INPUT} />
                </Field>
                {!o.id && (
                  <Field label="In stock now">
                    <input value={o.stock} onChange={(e) => setOption(o.key, { stock: e.target.value })} inputMode="numeric" placeholder="0" autoComplete="off" className={INPUT} />
                  </Field>
                )}
                {ofOption.map((d) => (
                  <Field key={d.id} label={d.required ? d.displayName : `${d.displayName}, optional`}>
                    <AttributeInput
                      definition={d}
                      optionValue="id"
                      value={o.attributes[d.id] ?? ""}
                      onChange={(value) => setOption(o.key, { attributes: { ...o.attributes, [d.id]: value } })}
                    />
                  </Field>
                ))}
              </div>
            </li>
          ))}
        </ul>
        {options.length < MAX_VARIANTS && (
          <div className="border-t border-line px-5 py-4">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setOptions((all) => [...all, { ...blankVariant(), key: `new-${added}` }]);
                setAdded(added + 1);
              }}
              className={SECONDARY}
            >
              Add another size or colour
            </button>
          </div>
        )}
      </Card>

      {stored && needsNewReview(stored, draft) && (
        <Notice tone="amber">
          These changes are checked before buyers see them. The product is off sale until that is done. Changing only prices, options or stock doesn&apos;t need a check.
        </Notice>
      )}
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        {mayGoOnSale && (
          <button type="button" disabled={disabled} onClick={() => save(true)} className={PRIMARY}>
            {saving ? "Saving…" : "Save and put on sale"}
          </button>
        )}
        <button type="submit" disabled={disabled} className={mayGoOnSale ? SECONDARY : PRIMARY}>
          {saving ? "Saving…" : stored ? "Save changes" : "Save as draft"}
        </button>
      </div>
    </form>
  );
}

function Field({ label, wide = false, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`flex min-w-0 flex-col justify-end gap-1.5 text-sm font-medium text-ink-soft ${wide ? "sm:col-span-2" : ""}`}>
      {label}
      {children}
    </label>
  );
}

/** Product details are stored by option key, those of an option to buy by option id (see ProductInput). */
function AttributeInput({ definition, optionValue, value, onChange }: {
  definition: AttributeDefinition;
  optionValue: "key" | "id";
  value: string;
  onChange: (value: string) => void;
}) {
  const choices = definition.dataType === "ENUM"
    ? definition.options.map((o) => ({ value: optionValue === "key" ? o.optionKey : o.id, label: o.displayValue }))
    : definition.dataType === "BOOLEAN"
      ? [{ value: "true", label: "Yes" }, { value: "false", label: "No" }]
      : null;
  if (choices) {
    return (
      <select value={value} onChange={(e) => onChange(e.target.value)} className={SELECT}>
        <option value="">Not set</option>
        {choices.map((c) => (
          <option key={c.value} value={c.value}>{c.label}</option>
        ))}
      </select>
    );
  }
  return (
    <input
      type={definition.dataType === "DATE" ? "date" : "text"}
      inputMode={definition.dataType === "NUMBER" ? "decimal" : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      maxLength={500}
      className={INPUT}
    />
  );
}
