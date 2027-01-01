import { can, signedIn, type Account } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { currencyExponent, fromMinor } from "@/lib/business/currency";
import { draftFrom } from "@/lib/business/product-input";
import type { Category, SellerProduct, SellerShop } from "@/lib/business/types";
import { ProductForm } from "./product-form";

/** Loads what the product form needs: categories, their details and the currency of the shop's country. */
export async function ProductEditor({ account, shop, stored }: { account: Account; shop: SellerShop; stored: SellerProduct | null }) {
  const [categories, market, definitions] = await signedIn(() => Promise.all([
    api.categories(),
    api.market(shop.primaryMarketCountryId),
    stored ? api.categoryAttributes(stored.categoryId) : [],
  ]));
  const exponent = currencyExponent(market.defaultCurrency);
  const start = draftFrom(
    stored,
    { countryId: market.countryId, currencyCode: market.defaultCurrency, exponent },
    (amountMinor) => fromMinor(amountMinor, exponent),
  );
  const choices = categoryChoices(categories);
  // A category that is no longer used stays selectable for the product that has it.
  if (stored && !choices.some((c) => c.id === stored.categoryId)) choices.unshift({ id: stored.categoryId, label: stored.categoryName });
  return (
    <ProductForm
      // Starts again from what was saved after every save.
      key={stored?.updatedAt ?? "new"}
      target={{ account: account.id, shopId: shop.id, productId: stored?.id ?? null }}
      stored={stored}
      start={start}
      urls={Object.fromEntries((stored?.media ?? []).flatMap((m) => (m.url ? [[m.mediaId, m.url]] : [])))}
      categories={choices}
      startDefinitions={definitions}
      currency={market.defaultCurrency}
      may={{ price: can(shop, "SHOP_ADMIN"), publish: can(shop, "LISTING_LIFECYCLE") }}
    />
  );
}

/** Every category with the names of those above it, e.g. "Food, Spices", in alphabetical order. */
function categoryChoices(categories: Category[]): { id: string; label: string }[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const label = (c: Category, depth = 0): string => {
    const parent = c.parentId && depth < 5 ? byId.get(c.parentId) : undefined;
    return parent ? `${label(parent, depth + 1)}, ${c.name}` : c.name;
  };
  return categories.map((c) => ({ id: c.id, label: label(c) })).sort((a, b) => a.label.localeCompare(b.label, "en"));
}
