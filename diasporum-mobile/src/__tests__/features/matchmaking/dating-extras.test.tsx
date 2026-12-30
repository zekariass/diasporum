/** Dating extras of a paid plan, and what everyone else sees in their place. */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { DatingExtrasSection } from "@/features/matchmaking/components/dating-extras-section";
import { ExtraFiltersSection } from "@/features/matchmaking/components/extra-filters-section";
import PassesScreen from "@/features/matchmaking/screens/passes-screen";
import type { MatchmakingReferenceData } from "@/features/matchmaking/types/matchmaking-types";
import { ToastProvider } from "@/shared/components/social/toast";

const mockPush = jest.fn();
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() };
const AUTH = { authenticated: true };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("@react-native-community/slider", () => () => null);
jest.mock("@/core/config/env", () => ({ appConfig: { apiBaseUrl: "http://localhost:8080" } }));
jest.mock("@/core/session/session-provider", () => ({ useSession: () => ({ apiClient: mockClient }) }));
jest.mock("@/features/messaging/hooks/use-realtime", () => {
  const realtime = { on: () => () => {}, onConnection: () => () => {} };
  return { useMessagingRealtime: () => realtime };
});
jest.mock("expo-router", () => ({
  router: { push: (...args: unknown[]) => mockPush(...args), canGoBack: () => false },
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = jest.requireActual("react");
    useEffect(() => cb(), [cb]);
  },
}));

const none = {
  intentions: [], timelines: [], education: [], smoking: [], drinking: [], minHeightCm: null, maxHeightCm: null,
};
let premium = true;
let boost: Record<string, unknown>;

beforeEach(() => {
  jest.clearAllMocks();
  premium = true;
  boost = { included: true, hours: 24, limit: 1, remaining: 1, activeUntil: null };
  mockClient.get.mockImplementation((path: string) => {
    if (path.endsWith("/billing/benefits"))
      return Promise.resolve({
        premium,
        benefits: premium
          ? [{ featureKey: "MATCHMAKING_SECOND_LOOK", limit: null, resetPeriod: null, quotaScope: null, remaining: null, settings: {} }]
          : [],
        offer: null,
      });
    if (path.endsWith("/matchmaking/boost"))
      return Promise.resolve(premium ? boost : { ...boost, included: false, remaining: 0 });
    if (path.endsWith("/extra-filters")) return Promise.resolve({ included: premium, filters: none });
    if (path.includes("/matchmaking/passes"))
      return Promise.resolve({
        items: [{ userId: "handle-1", displayName: "Selam", age: 31, city: "Leeds", country: "United Kingdom", photoUrl: null, avatarKey: null }],
        nextCursor: null,
      });
    return Promise.reject(new Error(path));
  });
});

const mount = (node: React.ReactElement) =>
  render(
    <SafeAreaProvider
      initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}
    >
      <ToastProvider>{node}</ToastProvider>
    </SafeAreaProvider>,
  );

const references = {
  profileOptions: {
    intentions: [
      { id: "MARRIAGE", label: "Marriage" },
      { id: "PREFER_NOT_TO_SAY", label: "Prefer not to say" },
    ],
  },
} as unknown as MatchmakingReferenceData;

it("starts a profile boost and says how long it lasts", async () => {
  await mount(<DatingExtrasSection />);
  expect(await screen.findByText(/for 24 hours · 1 left/)).toBeTruthy();
  mockClient.post.mockResolvedValue({ ...boost, remaining: 0, activeUntil: "2026-12-31T12:00:00Z" });
  await fireEvent.press(screen.getByLabelText("Start"));
  expect(await screen.findByText(/shown first until/)).toBeTruthy();
  expect(mockClient.post).toHaveBeenCalledWith("/api/v1/matchmaking/boost", {}, AUTH);
  expect(screen.queryByLabelText("Start")).toBeNull();
});

it("names the extras in one card to members without Premium", async () => {
  premium = false;
  await mount(<DatingExtrasSection />);
  await fireEvent.press(await screen.findByText("More from dating with Premium"));
  expect(mockPush).toHaveBeenCalledWith("/(app)/billing/plans");
  expect(screen.queryByText("Boost my profile")).toBeNull();
});

it("saves a filter straight away, without the non-answers", async () => {
  mockClient.put.mockResolvedValue({ included: true, filters: { ...none, intentions: ["MARRIAGE"] } });
  await mount(<ExtraFiltersSection references={references} />);
  await fireEvent.press(await screen.findByLabelText(/^Looking for/));
  expect(screen.queryByText("Prefer not to say")).toBeNull();
  await fireEvent.press(screen.getByText("Marriage"));
  const done = screen.queryByText(/^(Done|Apply)$/);
  if (done) await fireEvent.press(done);
  await waitFor(() =>
    expect(mockClient.put).toHaveBeenCalledWith(
      "/api/v1/matchmaking/extra-filters",
      { ...none, intentions: ["MARRIAGE"] },
      AUTH,
    ),
  );
  expect(await screen.findByText(/People who left an answer out are hidden/)).toBeTruthy();
});

it("brings back someone passed on", async () => {
  mockClient.delete.mockResolvedValue({ action: "PASS", status: "REWOUND", matched: false });
  await mount(<PassesScreen />);
  await fireEvent.press(await screen.findByLabelText("Bring Selam back"));
  expect(await screen.findByText("Selam is back in Discover")).toBeTruthy();
  expect(mockClient.delete).toHaveBeenCalledWith("/api/v1/matchmaking/passes/handle-1", AUTH);
  expect(screen.queryByText("Selam, 31")).toBeNull();
});

it("doesn't ask for passes without Premium", async () => {
  premium = false;
  await mount(<PassesScreen />);
  expect(await screen.findByText("See Premium")).toBeTruthy();
  expect(mockClient.get.mock.calls.some(([p]) => String(p).includes("/passes"))).toBe(false);
});
