import { FeatureStackLayout } from "@/core/navigation/feature-stack-layout";
import { DirectoryRightDrawer } from "@/features/business-directory/components/directory-right-drawer";

/** Business Directory: right drawer = menu (+ filters on the directory home). */
export default function BusinessesLayout() {
  return <FeatureStackLayout fallback={<DirectoryRightDrawer />} />;
}
