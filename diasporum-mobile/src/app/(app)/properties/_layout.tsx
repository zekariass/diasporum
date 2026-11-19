import { FeatureStackLayout } from "@/core/navigation/feature-stack-layout";
import { PropertyRightDrawer } from "@/features/property/components/property-right-drawer";

/** Properties: right drawer = menu (+ sorting/filters while discovery is mounted). */
export default function PropertiesLayout() {
  return <FeatureStackLayout fallback={<PropertyRightDrawer />} />;
}
