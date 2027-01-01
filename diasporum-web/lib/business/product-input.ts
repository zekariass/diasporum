import { toMinor } from "./currency.ts";
import { isUuid } from "./paths.ts";
import type { AttributeDefinition, SellerProduct } from "./types.ts";

/**
 * Turns the product form into the backend's ProductInput. Saving replaces the whole product, so
 * everything the form doesn't show (barcodes, parcel sizes, prices in other countries) is taken
 * from the stored product and sent back unchanged.
 */

export interface VariantDraft {
  /** Null for an option that isn't saved yet. */
  id: string | null;
  label: string;
  sku: string;
  price: string;
  /** Price before an offer; blank for none. */
  compareAt: string;
  /** First stock of a new option; later changes go through the stock form. */
  stock: string;
  /** definitionId → option id (choice lists) or typed value. */
  attributes: Record<string, string>;
}

export interface ProductDraft {
  name: string;
  description: string;
  brand: string;
  condition: string;
  categoryId: string;
  tags: string;
  /** attributeKey → option key (choice lists) or typed value. */
  attributes: Record<string, string>;
  photos: string[];
  variants: VariantDraft[];
}

export interface ProductContext {
  stored: SellerProduct | null;
  market: { countryId: string; currencyCode: string; exponent: number };
  definitions: AttributeDefinition[];
  /** Without it stored prices are kept and new options get none. */
  mayPrice: boolean;
}

export const MAX_PHOTOS = 8;
export const MAX_VARIANTS = 50;

/** Statuses in which buyers can see the product. */
const LIVE = new Set(["PUBLISHED", "OUT_OF_STOCK"]);

type Result = { ok: true; input: Record<string, unknown> } | { ok: false; error: string };

const fail = (error: string): Result => ({ ok: false, error });
const text = (value: string) => value.trim() || null;

export function splitTags(tags: string): string[] {
  const seen = new Map<string, string>();
  for (const tag of tags.split(",").map((t) => t.trim()).filter(Boolean)) {
    if (!seen.has(tag.toLowerCase())) seen.set(tag.toLowerCase(), tag);
  }
  return [...seen.values()];
}

export function buildProductInput(draft: ProductDraft, { stored, market, definitions, mayPrice }: ProductContext): Result {
  if (!draft.name.trim()) return fail("Give the product a name.");
  if (!draft.categoryId) return fail("Choose a category.");
  if (draft.photos.length > MAX_PHOTOS) return fail(`Use up to ${MAX_PHOTOS} photos.`);
  if (draft.variants.length === 0) return fail("Keep at least one option to buy.");
  if (draft.variants.length > MAX_VARIANTS) return fail(`Use up to ${MAX_VARIANTS} options.`);

  const attributes: Record<string, string> = {};
  for (const d of definitions.filter((d) => !d.variantLevel)) {
    const value = draft.attributes[d.attributeKey]?.trim();
    if (value) attributes[d.attributeKey] = value;
  }

  const many = draft.variants.length > 1;
  const variants: Record<string, unknown>[] = [];
  for (const [index, v] of draft.variants.entries()) {
    const name = v.label.trim() || (many ? `option ${index + 1}` : "");
    const of = name && many ? ` of ${name}` : "";
    const old = v.id ? stored?.variants.find((s) => s.id === v.id) : undefined;
    if (v.id && !old) return fail("This product was changed somewhere else. Reload the page and try again.");

    const kept = (old?.prices ?? [])
      .filter((p) => !(mayPrice && p.marketCountryId === market.countryId && p.amount.currencyCode === market.currencyCode))
      .map((p) => ({
        marketCountryId: p.marketCountryId,
        currencyCode: p.amount.currencyCode,
        amountMinor: p.amount.amountMinor,
        compareAtAmountMinor: p.compareAt?.amountMinor ?? null,
      }));
    const prices = [...kept];
    if (mayPrice && !v.price.trim() && stored && LIVE.has(stored.status)) return fail(`Add a price${of}.`);
    if (mayPrice && v.price.trim()) {
      const amount = toMinor(v.price, market.exponent);
      if (!amount) return fail(`Check the price${of}. Use a number such as 12${market.exponent ? `.${"5".padEnd(market.exponent, "0")}` : "00"}.`);
      const before = v.compareAt.trim() ? toMinor(v.compareAt, market.exponent) : null;
      if (v.compareAt.trim() && (before === null || before <= amount)) {
        return fail(`The price before the offer${of} must be higher than the price.`);
      }
      prices.push({
        marketCountryId: market.countryId, currencyCode: market.currencyCode, amountMinor: amount, compareAtAmountMinor: before,
      });
    }

    let initialStock: number | undefined;
    if (!old) {
      if (v.stock.trim() && !/^\d{1,6}$/.test(v.stock.trim())) return fail(`Enter the stock${of} as a whole number.`);
      initialStock = Number(v.stock.trim() || 0);
    }

    variants.push({
      ...(old ? { id: old.id } : {}),
      label: text(v.label),
      sku: text(v.sku),
      barcode: old?.barcode ?? null,
      weightGrams: old?.weightGrams ?? null,
      lengthMm: old?.lengthMm ?? null,
      widthMm: old?.widthMm ?? null,
      heightMm: old?.heightMm ?? null,
      attributes: definitions
        .filter((d) => d.variantLevel && v.attributes[d.id]?.trim())
        .map((d) => (d.dataType === "ENUM"
          ? { definitionId: d.id, optionId: v.attributes[d.id] }
          : { definitionId: d.id, value: v.attributes[d.id].trim() })),
      prices,
      ...(old ? {} : { initialStock }),
    });
  }

  return {
    ok: true,
    input: {
      categoryId: draft.categoryId,
      name: draft.name.trim(),
      description: text(draft.description),
      brand: text(draft.brand),
      condition: draft.condition,
      attributes,
      tags: splitTags(draft.tags),
      mediaIds: draft.photos,
      marketCountryIds: [...new Set([...(stored?.marketCountryIds ?? []), market.countryId])],
      variants,
    },
  };
}

/** The form's starting point: the stored product, or one blank option. */
export function draftFrom(
  stored: SellerProduct | null,
  market: ProductContext["market"],
  money: (amountMinor: number) => string,
): ProductDraft {
  if (!stored) {
    return {
      name: "", description: "", brand: "", condition: "NEW", categoryId: "", tags: "", attributes: {}, photos: [],
      variants: [blankVariant()],
    };
  }
  return {
    name: stored.name,
    description: stored.description ?? "",
    brand: stored.brand ?? "",
    condition: stored.condition ?? "NEW",
    categoryId: stored.categoryId,
    tags: stored.tags.join(", "),
    attributes: Object.fromEntries(Object.entries(stored.attributes ?? {}).map(([k, v]) => [k, String(v ?? "")])),
    photos: [...stored.media].sort((a, b) => a.displayOrder - b.displayOrder).map((m) => m.mediaId),
    variants: stored.variants.filter((v) => v.status === "ACTIVE").map((v) => {
      const price = v.prices.find((p) => p.marketCountryId === market.countryId && p.amount.currencyCode === market.currencyCode);
      return {
        id: v.id,
        label: v.label,
        sku: v.sku ?? "",
        price: price ? money(price.amount.amountMinor) : "",
        compareAt: price?.compareAt ? money(price.compareAt.amountMinor) : "",
        stock: "",
        attributes: Object.fromEntries(v.attributes.map((a) => [a.definitionId, a.optionId ?? a.value ?? ""])),
      };
    }),
  };
}

export function blankVariant(): VariantDraft {
  return { id: null, label: "", sku: "", price: "", compareAt: "", stock: "", attributes: {} };
}

/** Whether saving sends a product that buyers can see back to review (mirrors ProductService.update). */
export function needsNewReview(stored: SellerProduct, draft: ProductDraft): boolean {
  if (!LIVE.has(stored.status)) return false;
  const before = draftFrom(stored, { countryId: "", currencyCode: "", exponent: 0 }, String);
  const filled = (values: Record<string, string>) =>
    JSON.stringify(Object.entries(values).filter(([, v]) => v.trim()).sort(([a], [b]) => a.localeCompare(b)));
  return (["name", "description", "brand"] as const).some((k) => before[k].trim() !== draft[k].trim())
    || before.condition !== draft.condition
    || before.categoryId !== draft.categoryId
    || filled(before.attributes) !== filled(draft.attributes)
    || splitTags(before.tags).join("\n").toLowerCase() !== splitTags(draft.tags).join("\n").toLowerCase()
    || before.photos.join() !== draft.photos.join();
}

/** The form's data as it arrives from the browser, or null when it isn't a product form at all. */
export function parseDraft(value: unknown): ProductDraft | null {
  const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  const texts = (v: unknown): v is Record<string, string> => record(v) && Object.values(v).every((x) => typeof x === "string");
  if (!record(value) || !texts(value.attributes)) return null;
  const { name, description, brand, condition, categoryId, tags, attributes, photos, variants } = value;
  const fields: Record<string, unknown> = { name, description, brand, condition, categoryId, tags };
  if (!texts(fields) || !Array.isArray(photos) || !photos.every(isUuid) || !Array.isArray(variants)) return null;
  const drafts: VariantDraft[] = [];
  for (const v of variants) {
    if (!record(v) || !(v.id === null || isUuid(v.id)) || !texts(v.attributes)) return null;
    const { label, sku, price, compareAt, stock } = v;
    const own: Record<string, unknown> = { label, sku, price, compareAt, stock };
    if (!texts(own)) return null;
    drafts.push({ ...(own as Omit<VariantDraft, "id" | "attributes">), id: v.id, attributes: v.attributes });
  }
  return { ...(fields as Omit<ProductDraft, "attributes" | "photos" | "variants">), attributes, photos, variants: drafts };
}
