import { plural } from "./format.ts";
import type { AdDailyReport, DirectoryDailyReport, ProductCounts, ShopDashboard } from "./types.ts";

/** What the "Needs you today" list says. `page` links to a dashboard page; without it the item is done in the app. */
export interface TodayItem {
  key: string;
  title: string;
  detail: string;
  action?: { label: string; page: string; query: Record<string, string>; /** Part of that page to open at. */ at?: string };
}

export function todayItems(data: {
  shop: ShopDashboard | null;
  /** Null when the member doesn't handle orders. */
  seesOrders: boolean;
  products: ProductCounts | null;
  ads: AdDailyReport | null;
  directory: DirectoryDailyReport | null;
}): TodayItem[] {
  const { shop, products, ads, directory } = data;
  const items: TodayItem[] = [];
  if (shop && data.seesOrders) {
    if (shop.newOrders > 0) {
      items.push({
        key: "new", title: `${plural(shop.newOrders, "new order")} to accept`, detail: "Accept them so the buyers know you're on it",
        action: { label: "See orders", page: "orders", query: { filter: "PLACED" } },
      });
    }
    if (shop.awaitingDispatch > 0) {
      items.push({
        key: "send", title: `${plural(shop.awaitingDispatch, "order")} to send`, detail: "Accepted and waiting to go out",
        action: { label: "See orders", page: "orders", query: { filter: "TO_SEND" } },
      });
    }
    if (shop.openReturns > 0) {
      items.push({ key: "returns", title: `${plural(shop.openReturns, "return")} to look at`, detail: "Answer returns in the app" });
    }
  }
  if (products && products.lowStock > 0) {
    items.push({
      key: "stock", title: `${plural(products.lowStock, "product is", "products are")} running low`, detail: "Add stock before they sell out",
      action: { label: "Check stock", page: "products", query: { show: "LOW_STOCK" } },
    });
  }
  const rejected = products?.byStatus.REJECTED ?? 0;
  if (rejected > 0) {
    items.push({
      key: "rejected", title: `${plural(rejected, "product was", "products were")} not approved`, detail: "Change the details and send them again",
      action: { label: "See products", page: "products", query: { show: "REJECTED" } },
    });
  }
  if (ads && ads.waitingForFunds > 0) {
    items.push({
      key: "ads", title: `${plural(ads.waitingForFunds, "approved ad is", "approved ads are")} waiting to start`,
      detail: ads.waitingForFunds === 1 ? "It starts once you add funds" : "They start once you add funds",
      action: { label: "See ads", page: "ads", query: {} },
    });
  }
  if (directory && directory.unansweredReviews > 0) {
    items.push({
      key: "reviews", title: `${plural(directory.unansweredReviews, "review")} without a reply`, detail: "Everyone who looks at your profile sees your reply",
      action: { label: "Reply", page: "directory", query: { show: "UNANSWERED", profile: directory.unansweredProfileId ?? "" }, at: "reviews" },
    });
  }
  return items;
}
