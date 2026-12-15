/**
 * Seller product editor draft models and conversion from/to the backend
 * SellerProduct / VariantInput shapes (pure — unit tested).
 */
import { amountStepProblem, fromMinor, toMinor } from "./money-input";
import type {
  AttributeDefinition,
  PriceInput,
  SellerVariant,
  VariantInput,
} from "../types/shop-types";

export interface VariantDraft {
  key: string;
  /** Present for variants that already exist on the backend. */
  id: string | null;
  label: string;
  sku: string;
  barcode: string;
  price: string;
  compareAt: string;
  /** Initial stock — only sent for new variants; existing stock is managed in Inventory. */
  stock: string;
  onHand: number | null;
  weightGrams: string;
  lengthMm: string;
  widthMm: string;
  heightMm: string;
  /** definitionId -> optionId (ENUM) or raw value (TEXT/NUMBER/DATE) */
  attrs: Record<string, string>;
  /** Prices for markets other than the one being edited — preserved on save. */
  otherPrices: PriceInput[];
}

export interface PhotoDraft {
  key: string;
  uri: string | null;
  mediaId: string | null;
  uploading: boolean;
}

let draftSeq = 1;
export const nextDraftKey = () => `d${draftSeq++}`;

export const newVariant = (): VariantDraft => ({
  key: nextDraftKey(), id: null, label: "", sku: "", barcode: "", price: "", compareAt: "",
  stock: "1", onHand: null, weightGrams: "", lengthMm: "", widthMm: "", heightMm: "", attrs: {},
  otherPrices: [],
});

const numText = (value: number | null | undefined) => (value == null ? "" : String(value));

/** Prefills a draft from an existing variant; `marketCountryId` is the market whose price is edited. */
export function variantDraftFrom(variant: SellerVariant, marketCountryId: string | null): VariantDraft {
  const edited = variant.prices.find((p) => p.marketCountryId === marketCountryId) ?? null;
  return {
    key: nextDraftKey(),
    id: variant.id,
    label: variant.label ?? "",
    sku: variant.sku ?? "",
    barcode: variant.barcode ?? "",
    price: edited ? fromMinor(edited.amount.amountMinor, edited.amount.exponent) : "",
    compareAt: edited?.compareAt ? fromMinor(edited.compareAt.amountMinor, edited.compareAt.exponent) : "",
    stock: "",
    onHand: variant.onHand,
    weightGrams: numText(variant.weightGrams),
    lengthMm: numText(variant.lengthMm),
    widthMm: numText(variant.widthMm),
    heightMm: numText(variant.heightMm),
    attrs: Object.fromEntries(variant.attributes
      .map((a) => [a.definitionId, a.optionId ?? a.value ?? ""] as const)
      .filter(([, v]) => v !== "")),
    otherPrices: variant.prices
      .filter((p) => p.marketCountryId !== marketCountryId)
      .map((p) => ({
        marketCountryId: p.marketCountryId,
        currencyCode: p.amount.currencyCode,
        amountMinor: p.amount.amountMinor,
        compareAtAmountMinor: p.compareAt?.amountMinor ?? null,
      })),
  };
}

const intOrNull = (text: string) => {
  const value = parseInt(text, 10);
  return Number.isFinite(value) && value > 0 ? value : null;
};

/** Draft → VariantInput. Existing variants send their id and never initialStock. */
export function variantInputFrom(
  draft: VariantDraft,
  variantDefs: AttributeDefinition[],
  market: { countryId: string; currencyCode: string; exponent: number },
): VariantInput {
  const compareAt = toMinor(draft.compareAt, market.exponent);
  return {
    ...(draft.id ? { id: draft.id } : {}),
    label: draft.label.trim(),
    sku: draft.sku.trim() || null,
    barcode: draft.barcode.trim() || null,
    weightGrams: intOrNull(draft.weightGrams),
    lengthMm: intOrNull(draft.lengthMm),
    widthMm: intOrNull(draft.widthMm),
    heightMm: intOrNull(draft.heightMm),
    // Variant-level attributes — the backend derives the label from these
    // (e.g. "Red / M") when no manual label is given.
    attributes: variantDefs.filter((d) => draft.attrs[d.id]?.trim()).map((d) =>
      d.dataType === "ENUM"
        ? { definitionId: d.id, optionId: draft.attrs[d.id] }
        : { definitionId: d.id, value: draft.attrs[d.id].trim() }),
    prices: [
      {
        marketCountryId: market.countryId,
        currencyCode: market.currencyCode,
        amountMinor: toMinor(draft.price, market.exponent),
        compareAtAmountMinor: Number.isFinite(compareAt) ? compareAt : null,
      },
      ...draft.otherPrices.filter((p) => p.marketCountryId !== market.countryId),
    ],
    ...(draft.id ? {} : { initialStock: Math.max(0, parseInt(draft.stock, 10) || 0) }),
  };
}

/**
 * The step hint (e.g. "Use amounts in steps of 0.010.") when a variant's price or compare-at price is
 * not an amount the card provider can charge in the shop's currency; null when they are all fine.
 */
export function variantPriceStepProblem(drafts: readonly VariantDraft[], currencyCode: string): string | null {
  for (const draft of drafts) {
    const problem = amountStepProblem(draft.price, currencyCode) ?? amountStepProblem(draft.compareAt, currencyCode);
    if (problem) return problem;
  }
  return null;
}

const PUBLISH_ISSUE_LABELS: Record<string, string> = {
  SHOP_NOT_ACTIVE: "Your shop isn't live yet — finish setup and publish the shop.",
  SELLER_NOT_ACTIVE: "Your seller account is still under review.",
  CATEGORY_INACTIVE: "This category is no longer available — choose another.",
  MEDIA_REQUIRED: "Add at least one photo.",
  MEDIA_PROCESSING: "Photos are still processing.",
  VARIANT_REQUIRED: "Add at least one variant.",
  PRICE_REQUIRED_FOR_ENABLED_MARKET: "Every variant needs a price in each market it is sold in.",
  MARKET_REQUIRED: "Choose at least one market.",
};

export function publishIssueLabel(code: string): string {
  return PUBLISH_ISSUE_LABELS[code] ?? code.replaceAll("_", " ").toLowerCase();
}
