import { FeatureStackLayout } from "@/core/navigation/feature-stack-layout";
import { EventsRightDrawer } from "@/features/events/components/events-right-drawer";

/** Events: right drawer = feature navigation (+ filters on Discover). */
export default function EventsLayout() {
  return <FeatureStackLayout fallback={<EventsRightDrawer />} />;
}
