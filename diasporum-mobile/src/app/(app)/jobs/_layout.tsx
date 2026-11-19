import { FeatureStackLayout } from "@/core/navigation/feature-stack-layout";
import { JobsRightDrawer } from "@/features/jobs/components/job-drawers";

/** Jobs: right drawer = Jobs menu (+ filters while discovery is mounted). */
export default function JobsLayout() {
  return <FeatureStackLayout fallback={<JobsRightDrawer />} />;
}
