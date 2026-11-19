import { FeatureStackLayout } from "@/core/navigation/feature-stack-layout";
import { SpareBagRightDrawer } from "@/features/spare-bag/components/spare-bag-right-drawer";

/** Spare Bag: right drawer = feature menu, on every Spare Bag screen. */
export default function SpareBagLayout() {
  return <FeatureStackLayout fallback={<SpareBagRightDrawer />} />;
}
