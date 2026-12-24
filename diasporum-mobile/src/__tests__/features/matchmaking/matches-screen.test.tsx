/** Matches: who likes you as circles, then the mutual matches as rows. */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";

import MatchesScreen from "@/features/matchmaking/screens/matches-screen";
import type {
  MatchView,
  PublicMatchmakingProfile,
} from "@/features/matchmaking/types/matchmaking-types";

const mockClient = {
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  patch: jest.fn(),
  delete: jest.fn(),
};

jest.mock("@/global.css", () => ({}));
jest.mock("@/core/config/env", () => ({
  appConfig: { apiBaseUrl: "http://localhost:8080" },
}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => true),
  },
  useFocusEffect: (callback: () => void) =>
    jest.requireActual("react").useEffect(callback, [callback]),
}));
const mockOpenLeft = jest.fn();
jest.mock("@/core/navigation/drawer-context", () => ({
  useNavigationDrawers: () => ({ openLeft: mockOpenLeft }),
}));
jest.mock("@/core/session/session-provider", () => {
  let value: unknown;
  return {
    useSession: () =>
      (value ??= { apiClient: mockClient, session: { me: { id: "u1" } } }),
  };
});

const person = (
  userId: string,
  displayName: string,
  extra: Partial<PublicMatchmakingProfile> = {},
): PublicMatchmakingProfile => ({
  userId,
  displayName,
  avatarKey: "f01",
  photoUrl: null,
  photos: [],
  hasHiddenPhotos: true,
  nameRevealed: false,
  genderKey: "FEMALE",
  age: 29,
  city: "Lisbon",
  country: "Portugal",
  nationalityCountryId: null,
  religionId: null,
  educationLevel: null,
  occupation: null,
  relationshipIntention: null,
  maritalStatus: null,
  hasChildren: null,
  wantsChildren: null,
  smoking: null,
  drinking: null,
  activityLevel: null,
  heightCm: null,
  marriageTimeline: null,
  longDistanceRelationship: null,
  religionImportance: null,
  willingToRelocate: null,
  verificationStatus: "NOT_VERIFIED",
  ...extra,
});

const match = (id: string, other: PublicMatchmakingProfile, extra: Partial<MatchView> = {}): MatchView => ({
  id,
  status: "MATCHED",
  other,
  matchedAt: "2026-12-20T10:00:00Z",
  closedAt: null,
  conversationId: `conv-${id}`,
  reveal: null,
  ...extra,
});

let matches: MatchView[];
let likes: PublicMatchmakingProfile[];

function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <MatchesScreen />
    </SafeAreaProvider>,
  );
}

jest.setTimeout(30_000);

beforeEach(() => {
  jest.clearAllMocks();
  likes = [person("h7", "Star")];
  matches = [
    match("m1", person("h1", "Moon"), {
      reveal: {
        state: "REQUEST_RECEIVED",
        requestedAt: null,
        revealedAt: null,
        lockedUntil: null,
        canHide: false,
        canRequest: false,
        blockedBy: null,
        nextRequestAt: null,
        lockSeconds: 0,
        ownPhotosPublic: false,
      },
    }),
    match("m2", person("h2", "Sunny", { city: null, country: null }), { conversationId: null }),
  ];
  mockClient.get.mockImplementation((path: string) => {
    if (path.includes("/matchmaking/matches"))
      return Promise.resolve({ items: matches, nextCursor: null });
    if (path.includes("/likes/received"))
      return Promise.resolve({ items: likes, nextCursor: null });
    return Promise.resolve({ total: 0 });
  });
});

it("lists matches with the photo swap state and opens a match or its chat", async () => {
  await mount();

  expect(await screen.findByText("Moon, 29")).toBeTruthy();
  expect(screen.getByText("Matches · 2")).toBeTruthy();
  expect(screen.getByText("Wants to swap photos")).toBeTruthy();
  expect(screen.getByText("You matched — say hello")).toBeTruthy();
  // No chat button without a conversation.
  expect(screen.queryByLabelText("Chat with Sunny")).toBeNull();

  await fireEvent.press(screen.getByLabelText("View match with Moon. Wants to swap photos"));
  expect(router.push).toHaveBeenCalledWith("/(app)/matchmaking/matches/m1");
  await fireEvent.press(screen.getByLabelText("Chat with Moon"));
  expect(router.push).toHaveBeenLastCalledWith("/(app)/messages/conv-m1");
});

it("shows who likes you and opens their profile or every like", async () => {
  await mount();

  await fireEvent.press(await screen.findByLabelText("Star likes you. View profile"));
  expect(router.push).toHaveBeenCalledWith("/(app)/matchmaking/profile/h7");
  await fireEvent.press(screen.getByLabelText("All likes, 1"));
  expect(router.replace).toHaveBeenCalledWith("/(app)/matchmaking?tab=received");
});

it("explains how matches happen when there are none yet", async () => {
  matches = [];
  likes = [];
  await mount();

  expect(await screen.findByText("Your matches will appear here")).toBeTruthy();
  expect(screen.queryByText("Likes you")).toBeNull();
  await fireEvent.press(screen.getByLabelText("Discover people"));
  expect(router.replace).toHaveBeenCalledWith("/(app)/matchmaking");
});

it("keeps the back and app-menu buttons in the header", async () => {
  await mount();

  expect(await screen.findByLabelText("Back")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Open navigation menu"));
  expect(mockOpenLeft).toHaveBeenCalled();
});
