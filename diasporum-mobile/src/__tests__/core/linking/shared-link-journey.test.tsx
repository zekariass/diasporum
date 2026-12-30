/**
 * The real router with the app's real entry screens: a shared link opened while
 * signed out leads to signing in (and onboarding), then to what was shared.
 */
import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Text } from "react-native";
import { act, screen, waitFor } from "@testing-library/react-native";
import { Stack } from "expo-router";
import { renderRouter } from "expo-router/testing-library";

import AppLayout from "@/app/(app)/_layout";
import AuthLayout from "@/app/(auth)/_layout";
import Index from "@/app/index";
import OnboardingLayout from "@/app/(onboarding)/_layout";

type State = { auth: "unauthenticated" | "authenticated"; loading: boolean; step: string };
let mockState: State = { auth: "unauthenticated", loading: false, step: "main-app" };
const mockListeners = new Set<() => void>();
function mockUseState() {
  const react = jest.requireActual<typeof React>("react");
  return react.useSyncExternalStore(
    (l) => {
      mockListeners.add(l);
      return () => mockListeners.delete(l);
    },
    () => mockState,
  );
}
jest.mock("@/core/auth/auth-provider", () => ({
  useAuth: () => ({ authState: { status: mockUseState().auth } }),
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => {
    const s = mockUseState();
    const signedIn = s.auth === "authenticated" && !s.loading;
    return {
      session: signedIn ? { me: { id: "u1" }, access: null, memberships: [] } : null,
      isLoading: s.loading,
      error: null,
      onboardingStep: signedIn ? s.step : "details",
      refresh: jest.fn(),
    };
  },
}));
function mockPassThrough({ children }: { children?: React.ReactNode }) {
  return children ?? null;
}
jest.mock("@/core/session/community-capabilities", () => ({
  communityModuleForPath: () => null,
  isCommunityModuleEnabled: () => true,
  moduleLabel: () => "",
}));
jest.mock("@/core/revenuecat/revenuecat-provider", () => ({ RevenueCatProvider: mockPassThrough }));
jest.mock("@/features/notifications/hooks/use-activity", () => ({ ActivityProvider: mockPassThrough }));
jest.mock("@/features/notifications/hooks/use-push-notifications", () => ({ usePushNotifications: () => {} }));
jest.mock("@/shared/components/social/toast", () => ({ ToastProvider: mockPassThrough }));
jest.mock("@/core/navigation/drawer-context", () => ({ NavigationDrawerProvider: mockPassThrough }));
jest.mock("@/core/navigation/app-drawers", () => ({ AppDrawers: () => null }));
jest.mock("@/features/globe/components/globe-screen", () => ({ GlobeStatus: () => null }));
jest.mock("@/shared/theme/theme-provider", () => ({
  useThemePreference: () => ({ scheme: "dark", tokens: {} }),
}));
jest.mock("@/core/navigation/navigation-theme", () => ({
  buildNavigationTheme: () => jest.requireActual("expo-router").DarkTheme,
}));

const POST = "/posts/3f2b8c1e-0d4a-4c7b-9a51-6f0e2d9b7c88";
function page(name: string) {
  return function Page() {
    return <Text>{name}</Text>;
  };
}
function Screens() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
const open = (initialUrl: string) =>
  renderRouter(
    {
      _layout: Screens,
      index: Index,
      "(auth)/_layout": AuthLayout,
      "(auth)/login": page("Log in"),
      "(auth)/welcome": page("Welcome"),
      "(onboarding)/_layout": OnboardingLayout,
      "(onboarding)/details": page("Your details"),
      "(app)/_layout": AppLayout,
      "(app)/(tabs)/_layout": Screens,
      "(app)/(tabs)/index": page("Home"),
      "(app)/posts/[id]": page("The post"),
    },
    { initialUrl },
  );
const become = (next: Partial<State>) =>
  act(async () => {
    mockState = { ...mockState, ...next };
    mockListeners.forEach((l) => l());
  });

beforeEach(async () => {
  mockState = { auth: "unauthenticated", loading: false, step: "main-app" };
  await AsyncStorage.clear();
});

it("opens the post after signing in, with Home behind it", async () => {
  await open(POST);
  await waitFor(() => expect(screen).toHavePathname("/login"));
  await become({ auth: "authenticated", loading: true });
  await become({ loading: false });
  await waitFor(() => expect(screen).toHavePathname(POST));
  expect(screen.getByText("The post")).toBeTruthy();
  const { router } = jest.requireActual<typeof import("expo-router")>("expo-router");
  await act(async () => router.back());
  await waitFor(() => expect(screen).toHavePathname("/"));
});

it("opens the post after signing up and finishing onboarding", async () => {
  await open(POST);
  await waitFor(() => expect(screen).toHavePathname("/login"));
  await become({ auth: "authenticated", step: "details" });
  await waitFor(() => expect(screen).toHavePathname("/details"));
  await become({ step: "main-app" });
  await waitFor(() => expect(screen).toHavePathname(POST));
});

it("opens it directly, once, for someone already signed in", async () => {
  mockState = { ...mockState, auth: "authenticated" };
  await open(POST);
  await waitFor(() => expect(screen).toHavePathname(POST));
  expect(await AsyncStorage.getItem("diasporum:pending-link")).toBeNull();
});
