import { FeatureStackLayout } from "@/core/navigation/feature-stack-layout";
import { ShopRightDrawer } from "@/features/shop/components/shop-filter-drawers";

/**
 * Shopping marketplace section layout — the (tabs) group provides the
 * marketplace's own bottom navigation (Home, Browse, Sell, Inbox, Profile)
 * while product, cart, checkout, order and seller screens push on top.
 */
export default function ShopLayout() {
  // Right drawer = shop menu (+ category/sort/condition on Browse).
  return <FeatureStackLayout fallback={<ShopRightDrawer />} />;
}
