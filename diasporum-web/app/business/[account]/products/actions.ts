"use server";

import { redirect } from "next/navigation";
import type { ActionState } from "@/components/business/action-form";
import { attempt, can, pickShop, refreshDashboard, requireAccount, type Outcome } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { currencyExponent } from "@/lib/business/currency";
import { accountPath } from "@/lib/business/paths";
import { buildProductInput, parseDraft } from "@/lib/business/product-input";
import type { AttributeDefinition } from "@/lib/business/types";

/*
 * Product changes. Everything in the arguments comes from the browser: ids are checked before they
 * reach a URL (lib/business/api.ts) and the backend checks the member's rights on every call.
 */

/** The details a category asks for, when the category in the form changes. */
export async function loadAttributes(categoryId: string): Promise<Outcome<AttributeDefinition[]>> {
  return attempt(() => api.categoryAttributes(categoryId));
}

export interface SaveTarget {
  account: string;
  shopId: string;
  /** Null for a new product. */
  productId: string | null;
}

/** Saves the form, then puts the product on sale if asked. Opens the product's page when it worked. */
export async function saveProduct(target: SaveTarget, form: unknown, publish: boolean): Promise<ActionState> {
  const account = await requireAccount(target.account);
  const shop = pickShop(account, target.shopId);
  const draft = parseDraft(form);
  if (!shop || shop.id !== target.shopId || !draft) return { error: "Something is off with this page. Reload it and try again." };

  const context = await attempt(() => Promise.all([
    target.productId ? api.getProduct(shop.id, target.productId) : null,
    api.market(shop.primaryMarketCountryId),
    draft.categoryId ? api.categoryAttributes(draft.categoryId) : [],
  ]));
  if (!context.ok) return { error: context.error };
  const [stored, market, definitions] = context.data;
  const built = buildProductInput(draft, {
    stored,
    market: { countryId: market.countryId, currencyCode: market.defaultCurrency, exponent: currencyExponent(market.defaultCurrency) },
    definitions,
    mayPrice: can(shop, "SHOP_ADMIN"),
  });
  if (!built.ok) return { error: built.error };

  const saved = await attempt(() => (stored ? api.updateProduct(shop.id, stored.id, built.input) : api.createProduct(shop.id, built.input)));
  if (!saved.ok) return { error: saved.error };
  const published = publish ? await attempt(() => api.changeProduct(shop.id, saved.data.id, "publish")) : null;
  refreshDashboard();
  // The product is saved either way: its page lists what is missing when it couldn't go on sale.
  redirect(accountPath(account.id, `products/${saved.data.id}`, {
    shop: account.shops.length > 1 ? shop.id : null,
    saved: published === null ? "yes" : published.ok ? "published" : "incomplete",
  }));
}

export async function publishProduct(shopId: string, productId: string): Promise<ActionState> {
  return change(shopId, productId, "publish");
}

export async function pauseProduct(shopId: string, productId: string): Promise<ActionState> {
  return change(shopId, productId, "pause");
}

async function change(shopId: string, productId: string, to: "publish" | "pause"): Promise<ActionState> {
  const result = await attempt(() => api.changeProduct(shopId, productId, to));
  refreshDashboard();
  return result.ok ? {} : { error: result.error };
}

const WHOLE = /^\d{1,6}$/;

/**
 * Sets the stock of one option. Sent as the difference from the number the member saw, so that
 * orders placed meanwhile are still taken off.
 */
export async function setStock(
  shopId: string, variantId: string, locationId: string, seen: number, _state: ActionState, form: FormData,
): Promise<ActionState> {
  const next = String(form.get("count") ?? "").trim();
  const low = String(form.get("low") ?? "").trim();
  const reason = String(form.get("reason") ?? "").trim();
  if (!Number.isInteger(seen) || !WHOLE.test(next) || (low && !WHOLE.test(low))) return { error: "Use whole numbers for the stock." };
  const delta = Number(next) - seen;
  if (delta === 0 && !low) return {};
  const result = await attempt(() => api.adjustStock(shopId, {
    variantId, locationId, delta, reason: delta === 0 ? null : reason.slice(0, 500) || "Stock count", lowStockThreshold: low ? Number(low) : null,
  }));
  refreshDashboard();
  return result.ok ? {} : { error: result.error };
}
