import { FeatureStackLayout } from "@/core/navigation/feature-stack-layout";
import { VehiclesRightDrawer } from "@/features/vehicles/components/vehicles-right-drawer";

/** Vehicles: right drawer = menu (+ sorting/filters on discovery). */
export default function VehiclesLayout() {
  return <FeatureStackLayout fallback={<VehiclesRightDrawer />} />;
}
