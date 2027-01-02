import { plural } from "./format.ts";
import type { AdDailyReport, DirectoryDailyReport, EventDailyReport, ProductCounts, ReturnCounts, ShopDashboard } from "./types.ts";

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
  returns: ReturnCounts | null;
  unreadMessages: number;
  events: Pick<EventDailyReport, "refundRequests" | "refundEventId"> | null;
  products: ProductCounts | null;
  ads: AdDailyReport | null;
  directory: DirectoryDailyReport | null;
}): TodayItem[] {
  const { shop, returns, unreadMessages, events, products, ads, directory } = data;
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
  }
  if (returns && returns.problemsToAnswer > 0) {
    items.push({
      key: "problems", title: `${plural(returns.problemsToAnswer, "buyer")} reported a problem`, detail: "Answer in time, or Dyaspor decides without you",
      action: { label: "Answer", page: "returns", query: { show: "PROBLEMS" } },
    });
  }
  if (returns && returns.toAnswer > 0) {
    items.push({
      key: "returns", title: `${plural(returns.toAnswer, "return")} to answer`, detail: "Your money for these orders is on hold until then",
      action: { label: "See returns", page: "returns", query: { show: "TO_ANSWER" } },
    });
  }
  if (events && events.refundRequests > 0 && events.refundEventId) {
    items.push({
      key: "refunds", title: `${plural(events.refundRequests, "ticket buyer")} asked for a refund`, detail: "Say yes or no, so they know where they stand",
      action: { label: "Answer", page: `events/${events.refundEventId}/refunds`, query: {} },
    });
  }
  if (unreadMessages > 0) {
    items.push({
      key: "messages", title: plural(unreadMessages, "unread message"), detail: "From people who wrote to you",
      action: { label: "Read", page: "messages", query: {} },
    });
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
  if (shop && data.seesOrders && shop.unansweredReviews > 0) {
    items.push({
      key: "shop-reviews", title: `${plural(shop.unansweredReviews, "shop review")} without a reply`, detail: "Buyers read your replies before they order",
      action: { label: "Reply", page: "products/reviews", query: { show: "UNANSWERED" } },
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
