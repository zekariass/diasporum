import { FeatureStackLayout } from "@/core/navigation/feature-stack-layout";
import { ServicesRightDrawer } from "@/features/services/components/service-drawer";

/** Services: right drawer = marketplace menu (+ category filter on home). */
export default function ServicesLayout() {
  return <FeatureStackLayout fallback={<ServicesRightDrawer />} />;
}
