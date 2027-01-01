import assert from "node:assert/strict";
import { test } from "node:test";
import { currencyExponent, fromMinor, toMinor } from "./currency.ts";
import { blankVariant, buildProductInput, draftFrom, needsNewReview, parseDraft, splitTags, type ProductDraft } from "./product-input.ts";
import type { AttributeDefinition, SellerProduct } from "./types.ts";

const PHOTO = "0b6f7a0e-1c2d-4e3f-8a9b-0c1d2e3f4a5b";
const market = { countryId: "uk", currencyCode: "GBP", exponent: 2 };
const gbp = (amountMinor: number) => ({ amountMinor, currencyCode: "GBP", exponent: 2 });
const usd = (amountMinor: number) => ({ amountMinor, currencyCode: "USD", exponent: 2 });

const definitions = [
  { id: "d-origin", attributeKey: "origin", displayName: "Origin", dataType: "TEXT", required: false, variantLevel: false, options: [] },
  { id: "d-size", attributeKey: "size", displayName: "Size", dataType: "ENUM", required: true, variantLevel: true, options: [{ id: "o-l", optionKey: "l", displayValue: "Large" }] },
] satisfies AttributeDefinition[];

const stored: SellerProduct = {
  id: "p", categoryId: "c", categoryName: "Spices", name: "Berbere", description: null, brand: null, condition: "NEW",
  attributes: { origin: "Ethiopia" }, tags: ["spice"], media: [{ mediaId: PHOTO, url: null, displayOrder: 0 }], marketCountryIds: ["us"],
  variants: [{
    id: "v", label: "500 g", sku: null, barcode: "123", weightGrams: 500, lengthMm: null, widthMm: null, heightMm: null, status: "ACTIVE",
    attributes: [{ definitionId: "d-size", optionId: "o-l", value: null }],
    prices: [{ marketCountryId: "uk", amount: gbp(850), compareAt: null }, { marketCountryId: "us", amount: usd(1100), compareAt: null }], onHand: 4,
  }],
  status: "PUBLISHED", updatedAt: "", publishIssues: [],
};
const context = { stored, market, definitions, mayPrice: true };
const draft = (): ProductDraft => draftFrom(stored, market, (n) => fromMinor(n, 2));
const built = (d: ProductDraft, c: Parameters<typeof buildProductInput>[1] = context) => {
  const result = buildProductInput(d, c);
  if (!result.ok) throw new Error(result.error);
  return result.input as { attributes: object; marketCountryIds: string[]; variants: Record<string, unknown>[] };
};
const refusal = (d: ProductDraft, c: Parameters<typeof buildProductInput>[1] = context) => {
  const result = buildProductInput(d, c);
  return result.ok ? null : result.error;
};

test("amounts are read as typed, without rounding", () => {
  assert.equal(toMinor("12.5", 2), 1250);
  assert.equal(toMinor("12,50", 2), 1250);
  assert.equal(toMinor("0.29", 2), 29);
  assert.equal(toMinor("1200", 0), 1200);
  for (const bad of ["", "-1", "1.234", "1,200.00", "abc"]) assert.equal(toMinor(bad, 2), null, bad);
  assert.equal(currencyExponent("UGX"), 0);
  assert.equal(currencyExponent("KWD"), 3);
});

test("saving without a change sends back what the form doesn't show", () => {
  const input = built(draft());
  const [variant] = input.variants;
  assert.equal(variant.id, "v");
  assert.equal(variant.barcode, "123");
  assert.equal(variant.weightGrams, 500);
  assert.equal("initialStock" in variant, false);
  assert.deepEqual(variant.attributes, [{ definitionId: "d-size", optionId: "o-l" }]);
  assert.deepEqual(variant.prices, [
    { marketCountryId: "us", currencyCode: "USD", amountMinor: 1100, compareAtAmountMinor: null },
    { marketCountryId: "uk", currencyCode: "GBP", amountMinor: 850, compareAtAmountMinor: null },
  ]);
  assert.deepEqual(input.marketCountryIds, ["us", "uk"]);
  assert.deepEqual(input.attributes, { origin: "Ethiopia" });
});

test("a member who may not price keeps the stored prices, whatever the form says", () => {
  const d = draft();
  d.variants[0].price = "1.00";
  const prices = built(d, { ...context, mayPrice: false }).variants[0].prices as { amountMinor: number }[];
  assert.deepEqual(prices.map((p) => p.amountMinor), [850, 1100]);
});

test("mistakes are named", () => {
  const change = (fn: (d: ProductDraft) => void) => {
    const d = draft();
    fn(d);
    return refusal(d);
  };
  assert.equal(change((d) => { d.name = " "; }), "Give the product a name.");
  assert.equal(change((d) => { d.categoryId = ""; }), "Choose a category.");
  assert.equal(change((d) => { d.variants = []; }), "Keep at least one option to buy.");
  assert.equal(change((d) => { d.variants[0].price = "free"; }), "Check the price. Use a number such as 12.50.");
  assert.equal(change((d) => { d.variants[0].price = ""; }), "Add a price.");
  assert.equal(change((d) => { d.variants[0].compareAt = "8"; }), "The price before the offer must be higher than the price.");
  assert.equal(change((d) => { d.variants[0].id = "gone"; }), "This product was changed somewhere else. Reload the page and try again.");
  assert.equal(change((d) => { d.variants.push({ ...blankVariant(), price: "2", stock: "-3" }); }), "Enter the stock of option 2 as a whole number.");
});

test("a new product starts as a draft that may have no price yet", () => {
  const d = { ...draftFrom(null, market, String), name: "Coffee", categoryId: "c" };
  d.variants[0].stock = "12";
  const input = built(d, { ...context, stored: null });
  assert.equal(input.variants[0].initialStock, 12);
  assert.deepEqual(input.variants[0].prices, []);
  assert.deepEqual(input.marketCountryIds, ["uk"]);
});

test("only changes buyers can see send a live product back to review", () => {
  const price = draft();
  price.variants[0].price = "9";
  assert.equal(needsNewReview(stored, price), false);
  assert.equal(needsNewReview(stored, { ...draft(), name: "Berbere mix" }), true);
  assert.equal(needsNewReview(stored, { ...draft(), photos: [] }), true);
  assert.equal(needsNewReview({ ...stored, status: "DRAFT" }, { ...draft(), name: "Berbere mix" }), false);
});

test("tags are split and repeated ones dropped", () => {
  assert.deepEqual(splitTags("spice, Spice ,, hot "), ["spice", "hot"]);
});

test("only a product form is accepted from the browser", () => {
  const form = { ...draft(), variants: [{ ...draft().variants[0], id: PHOTO }] };
  assert.deepEqual(parseDraft(JSON.parse(JSON.stringify(form))), form);
  for (const bad of [
    null, "x", [], {}, { ...form, name: 1 }, { ...form, photos: ["../x"] }, { ...form, attributes: { a: {} } },
    { ...form, variants: [{ ...form.variants[0], id: "v" }] }, { ...form, variants: [null] },
  ]) {
    assert.equal(parseDraft(bad), null);
  }
});
