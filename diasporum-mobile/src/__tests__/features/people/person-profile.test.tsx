/**
 * PersonProfileScreen: profile card with counts and Follow back, posts from
 * the author timeline, Message, unavailable (404) state and the blocked
 * state that only offers Unblock.
 */

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { router } from "expo-router";

import PersonProfileScreen from "@/features/people/screens/person-profile-screen";
import { ApiError } from "@/core/api/api-error";

const mockClient = { get: jest.fn(), post: jest.fn(), delete: jest.fn() };

jest.setTimeout(20000);

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({ userId: "u2" }),
}));
jest.mock("@/features/feed/components/media-image", () => ({ MediaImage: () => null }));
jest.mock("@/features/feed/components/post-item", () => {
  const { Text } = jest.requireActual("react-native");
  return { PostItem: ({ item }: { item: { body: string } }) => <Text>{item.body}</Text> };
});
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: { me: { id: "me", email: "me@test.com" }, memberships: [], activeCommunityId: "k1" },
  }),
}));

const profile = (relationship: Record<string, boolean>) => ({
  profile: {
    id: "u2",
    username: "selam",
    displayName: "Selam T.",
    accountStatus: "ACTIVE",
    profileCompleted: true,
    originCountryId: null,
    currentCountryId: null,
    avatarMediaId: null,
    bio: "Coffee and code",
  },
  followerCount: 12,
  followingCount: 3,
  relationship: {
    following: false,
    followedBy: false,
    mutual: false,
    friends: false,
    blockedByMe: false,
    ...relationship,
  },
});

const post = { itemId: "FEED_POST:p1", sourceId: "p1", contentType: "GENERAL", body: "Hello Leeds" };

async function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <PersonProfileScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => jest.clearAllMocks());

describe("PersonProfileScreen", () => {
  it("shows the card, counts, Follow back and the author's posts", async () => {
    mockClient.get.mockImplementation((path: string) =>
      path === "/api/v1/social/profiles/u2"
        ? Promise.resolve(profile({ followedBy: true }))
        : path.startsWith("/api/v1/feed/authors/u2/posts")
          ? Promise.resolve({ items: [post], nextCursor: null })
          : Promise.reject(new Error("unexpected " + path)));
    mockClient.post.mockResolvedValue({ following: true });
    await mount();
    expect(await screen.findByText("Selam T.")).toBeTruthy();
    expect(screen.getByText("Follows you")).toBeTruthy();
    expect(screen.getByText("Coffee and code")).toBeTruthy();
    expect(await screen.findByText("Hello Leeds")).toBeTruthy();
    expect(screen.getByText("12")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Follow back Selam T."));
    await waitFor(() => expect(screen.getByText("Friends")).toBeTruthy());
    expect(screen.queryByText("Follows you")).toBeNull();
    expect(screen.getByText("13")).toBeTruthy(); // follower count follows the follow
  });

  it("messages the person", async () => {
    mockClient.get.mockImplementation((path: string) =>
      path === "/api/v1/social/profiles/u2"
        ? Promise.resolve(profile({}))
        : Promise.resolve({ items: [], nextCursor: null }));
    mockClient.post.mockResolvedValue({ id: "conv-3", status: "REQUESTED" });
    await mount();
    await fireEvent.press(await screen.findByLabelText("Message Selam T."));
    await waitFor(() =>
      expect(jest.mocked(router.push)).toHaveBeenCalledWith("/(app)/messages/conv-3"),
    );
  });

  it("shows an unavailable state for missing or blocking accounts", async () => {
    mockClient.get.mockRejectedValue(
      new ApiError({ code: "NOT_FOUND", httpStatus: 404, backendCode: "USER_NOT_FOUND" }),
    );
    await mount();
    expect(await screen.findByText("This account isn't available")).toBeTruthy();
  });

  it("offers only Unblock for someone the viewer blocked and hides their posts", async () => {
    mockClient.get.mockImplementation((path: string) =>
      path === "/api/v1/social/profiles/u2"
        ? Promise.resolve(profile({ blockedByMe: true }))
        : Promise.reject(new Error("posts must not load for a blocked person")));
    mockClient.delete.mockResolvedValue(undefined);
    await mount();
    expect(await screen.findByText(/You blocked Selam T\./)).toBeTruthy();
    expect(screen.queryByLabelText("Message Selam T.")).toBeNull();
    expect(mockClient.get.mock.calls.some((c) => String(c[0]).includes("/feed/authors/"))).toBe(false);
    await fireEvent.press(screen.getByLabelText("Unblock Selam T."));
    expect(mockClient.delete).toHaveBeenCalledWith("/api/v1/social/blocks/u2", { authenticated: true });
  });
});
