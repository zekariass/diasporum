/**
 * Authenticated route group layout.
 * Guards: must be authenticated AND fully onboarded.
 * Unauthenticated → login. Onboarding incomplete → onboarding flow.
 *
 * Hosts the app drawers (left = global feature navigation, right = the
 * current feature's registered drawer, community = community switching) and
 * the screen-edge gestures (left → navigation, right → feature drawer).
 */

import { useMemo } from "react";
import {
  Redirect,
  useRouter,
  Stack,
  ThemeProvider as NavigationThemeProvider,
  useLocalSearchParams,
  usePathname,
} from "expo-router";

import { useAuth } from "@/core/auth/auth-provider";
import { useSession } from "@/core/session/session-provider";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { UnavailableState } from "@/shared/components/unavailable-state";
import { ErrorState } from "@/shared/components/error-state";
import {
  communityModuleForPath,
  moduleLabel,
  isCommunityModuleEnabled,
} from "@/core/session/community-capabilities";
import { NavigationDrawerProvider } from "@/core/navigation/drawer-context";
import { AppDrawers } from "@/core/navigation/app-drawers";
import { buildNavigationTheme } from "@/core/navigation/navigation-theme";
import { useThemePreference } from "@/shared/theme/theme-provider";
import { ActivityProvider } from "@/features/notifications/hooks/use-activity";
import { usePushNotifications } from "@/features/notifications/hooks/use-push-notifications";
import { ToastProvider } from "@/shared/components/social/toast";
import { FEATURE_FLAGS } from "@/core/config/feature-flags";
import { RevenueCatProvider } from "@/core/revenuecat/revenuecat-provider";

export default function AppLayout() {
  const { authState } = useAuth();
  const { session, isLoading, error, onboardingStep, refresh } = useSession();
  const { scheme, tokens } = useThemePreference();
  const navigationTheme = useMemo(() => buildNavigationTheme(scheme, tokens), [scheme, tokens]);
  const pathname = usePathname();
  const router = useRouter();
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
      <UnavailableState
        feature={moduleLabel(requiredModule)}
        primaryLabel="Back to Home"
        onPrimary={() => router.replace("/(app)/(tabs)" as never)}
        secondaryLabel="Switch community"
        onSecondary={() => router.replace("/(app)/(tabs)/discover" as never)}
      />
    );
  }

  return (
    <RevenueCatProvider userId={session?.me.id}>
      <PushNotifications />
      <ActivityProvider>
        <ToastProvider>
          <NavigationDrawerProvider>
            {/* Drawers open from header buttons only: screen-edge swipes are
                the system Back gesture on Android and on pushed iOS screens. */}
            <NavigationThemeProvider value={navigationTheme}>
              <Stack screenOptions={{ headerShown: false }} />
            </NavigationThemeProvider>
            <AppDrawers />
          </NavigationDrawerProvider>
        </ToastProvider>
      </ActivityProvider>
    </RevenueCatProvider>
  );
}

/** Registers for push and opens tapped notifications; renders nothing. */
function PushNotifications() {
  usePushNotifications();
  return null;
}
