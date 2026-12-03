/**
 * Authenticated route group layout.
 * Guards: must be authenticated AND fully onboarded.
 * Unauthenticated → login. Onboarding incomplete → onboarding flow.
 *
 * Hosts the app drawers (left = global feature navigation, right = the
 * current feature's registered drawer, community = community switching) and
 * the screen-edge gestures (left → navigation, right → feature drawer).
 */

import {
  Redirect,
  Stack,
  useLocalSearchParams,
  usePathname,
} from "expo-router";

import { useAuth } from "@/core/auth/auth-provider";
import { useSession } from "@/core/session/session-provider";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import {
  communityModuleForPath,
  isCommunityModuleEnabled,
} from "@/core/session/community-capabilities";
import { NavigationDrawerProvider } from "@/core/navigation/drawer-context";
import { DrawerEdgeGestures } from "@/core/navigation/drawer-edge-gestures";
import { AppDrawers } from "@/core/navigation/app-drawers";
import { ActivityProvider } from "@/features/notifications/hooks/use-activity";
import { ToastProvider } from "@/shared/components/social/toast";
import { FEATURE_FLAGS } from "@/core/config/feature-flags";

export default function AppLayout() {
  const { authState } = useAuth();
  const { session, isLoading, error, onboardingStep, refresh } = useSession();
  const pathname = usePathname();
  const params = useLocalSearchParams<{ mode?: string | string[] }>();
  const mode = Array.isArray(params.mode) ? params.mode[0] : params.mode;
  const requiredModule = communityModuleForPath(pathname, mode);
  const clipsPath = /(?:^|\/)reels(?:\/|$)/.test(pathname.split("?")[0]);

  if (authState.status === "loading" || isLoading) {
    return <LoadingScreen />;
  }

  if (authState.status === "unauthenticated") {
    return <Redirect href="/(auth)/login" />;
  }

  if (error && !session) {
    return <ErrorState message={error} onRetry={refresh} />;
  }

  if (onboardingStep !== "main-app") {
    return <Redirect href={`/(onboarding)/${onboardingStep}` as never} />;
  }

  if (!FEATURE_FLAGS.clips && clipsPath) {
    return <Redirect href="/(app)/(tabs)" />;
  }

  if (
    requiredModule &&
    !isCommunityModuleEnabled(session?.access, requiredModule)
  ) {
    return (
      <ErrorState
        message="This feature isn't available in your active community. Switch communities or return to an enabled feature."
        onRetry={refresh}
      />
    );
  }

  return (
    <ActivityProvider>
      <ToastProvider>
        <NavigationDrawerProvider>
          <DrawerEdgeGestures>
            <Stack screenOptions={{ headerShown: false }} />
          </DrawerEdgeGestures>
          <AppDrawers />
        </NavigationDrawerProvider>
      </ToastProvider>
    </ActivityProvider>
  );
}
