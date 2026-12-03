/**
 * PostDetailScreen: author → profile navigation, a dedicated unavailable state
 * for deleted/hidden posts (404/403) and a retryable error for other failures.
 */

import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { router } from "expo-router";

import PostDetailScreen from "@/features/feed/screens/post-detail-screen";
import { ApiError } from "@/core/api/api-error";

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() };

jest.setTimeout(20000);

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({ id: "p1" }),
}));
jest.mock("@/features/feed/components/media-image", () => ({ MediaImage: () => null }));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: { me: { id: "me" }, profile: { displayName: "Me" }, memberships: [], activeCommunityId: "k1" },
  }),
}));

const detail = {
  post: {
    id: "p1",
    authorId: "u2",
    communityId: "k1",
    countryId: "gb",
    postType: "GENERAL",
    status: "PUBLISHED",
    scope: "COMMUNITY",
    title: null,
    body: "Who is going to the meetup?",
    linkUrl: null,
    categoryId: null,
    commentsEnabled: true,
    commentCount: 0,
    reactionCount: 0,
    shareCount: 0,
    publishedAt: "2026-11-18T10:00:00Z",
    createdAt: "2026-11-18T10:00:00Z",
    targetMode: "SINGLE_COMMUNITY",
    ctaLabel: null,
    ctaUrl: null,
    sponsored: false,
  },
  tags: [],
  media: [],
  viewerReaction: null,
  saved: false,
};

async function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <PostDetailScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => jest.clearAllMocks());

describe("PostDetailScreen", () => {
  it("opens the author's profile from the post header", async () => {
    mockClient.get.mockImplementation((path: string) =>
      path === "/api/v1/feed/posts/p1"
        ? Promise.resolve(detail)
        : path.startsWith("/api/v1/feed/authors")
          ? Promise.resolve([{ id: "u2", username: "selam", displayName: "Selam T.", avatarMediaId: null }])
          : Promise.resolve({ items: [], nextCursor: null }),
    );
    await mount();
    expect(await screen.findByText("Who is going to the meetup?")).toBeTruthy();
    await fireEvent.press(await screen.findByLabelText("View Selam T.'s profile"));
    expect(jest.mocked(router.push)).toHaveBeenCalledWith("/(app)/people/u2");
  });

  it("shows an unavailable state for a deleted or hidden post", async () => {
    mockClient.get.mockRejectedValue(
      new ApiError({ code: "NOT_FOUND", httpStatus: 404, backendCode: "POST_NOT_FOUND" }),
    );
    await mount();
    expect(await screen.findByText("This post isn't available")).toBeTruthy();
    expect(screen.getByLabelText("Back")).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
  });

  it("offers a retry for transient failures", async () => {
    mockClient.get.mockRejectedValue(new ApiError({ code: "NETWORK_ERROR" }));
    await mount();
    expect(await screen.findByText("Couldn't load this post")).toBeTruthy();
    mockClient.get.mockImplementation((path: string) =>
      path === "/api/v1/feed/posts/p1"
        ? Promise.resolve(detail)
        : path.startsWith("/api/v1/feed/authors")
          ? Promise.resolve([])
          : Promise.resolve({ items: [], nextCursor: null }),
    );
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Who is going to the meetup?")).toBeTruthy();
  });
});
