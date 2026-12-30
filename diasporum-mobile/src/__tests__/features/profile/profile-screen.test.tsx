import React from "react";
import { Alert, Share } from "react-native";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import ProfileScreen from "@/features/profile/screens/profile-screen";
import type { FeedItem } from "@/features/feed/types/feed-types";

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => false),
};
const mockClient = {
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  patch: jest.fn(),
  delete: jest.fn(),
};

const mockOpenCommunity = jest.fn();

jest.mock("@/global.css", () => ({}));
jest.mock("@/core/navigation/drawer-context", () => ({
  useNavigationDrawers: () => ({ openCommunity: mockOpenCommunity }),
}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  router: mockRouter,
  // The tab is always focused in these tests: run the callback on mount.
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = jest.requireActual("react");
    useEffect(() => cb(), [cb]);
  },
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: mockSession,
  }),
}));
jest.mock("@/features/feed/components/media-image", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    MediaImage: () => React.createElement(View),
    clearMediaCache: jest.fn(),
  };
});

const mockSession = {
  me: {
    id: "user-1",
    email: "amani@test.com",
    accountStatus: "ACTIVE",
    emailVerifiedAt: null,
  },
  profile: {
    id: "user-1",
    username: "amani",
    displayName: "Amani Tesfaye",
    bio: "Connecting the diaspora",
    city: "Berlin",
    dateOfBirth: null,
    originCountryId: "origin-1",
    currentCountryId: "dest-1",
    accountStatus: "ACTIVE",
    profileCompleted: true,
    avatarMediaId: null,
  },
  memberships: [],
  activeCommunityId: "community-1",
  access: {
    defaultCommunityId: "community-1",
    communities: [
      { communityId: "community-1", communityName: "Eritreans in Germany", accessType: "DEFAULT", modules: {} },
    ],
  },
};

const POST: FeedItem = {
  itemId: "FEED_POST:post-1",
  contentType: "GENERAL",
  sourceModule: "feed",
  sourceId: "post-1",
  author: {
    id: "user-1",
    username: "amani",
    displayName: "Amani Tesfaye",
    accountStatus: "ACTIVE",
    profileCompleted: true,
    avatarMediaId: null,
  },
  communityId: "community-1",
  publishedAt: "2026-10-01T10:00:00Z",
  title: null,
  body: "Hello Diaspora",
  mediaIds: [],
  commentCount: 2,
  reactionCount: 5,
  shareCount: 0,
  viewerReaction: null,
  viewed: false,
  saved: false,
  payload: {},
  media: [],
  tags: [],
  targetMode: "SINGLE_COMMUNITY",
  targetCommunityIds: [],
  ctaLabel: null,
  ctaUrl: null,
};

async function renderScreen() {
  return await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ProfileScreen />
    </SafeAreaProvider>,
  );
}

function mockDefaultResponses() {
  mockClient.get.mockImplementation((url: string) => {
    if (url.startsWith("/api/v1/feed/mine?")) {
      return Promise.resolve({ items: [POST], nextCursor: null, total: 4 });
    }
    if (url.startsWith("/api/v1/social/followers")) {
      return Promise.resolve({ items: [], total: 7, page: 0, size: 1 });
    }
    if (url.startsWith("/api/v1/social/following")) {
      return Promise.resolve({ items: [], total: 3, page: 0, size: 1 });
    }
    if (url.startsWith("/api/v1/taxonomy/countries/")) {
      return Promise.resolve({ id: "origin-1", name: "Eritrea" });
    }
    if (url.startsWith("/api/v1/communities/overview")) {
      return Promise.resolve({ items: [{ communityId: "community-1", memberCount: 12900 }] });
    }
    if (url.startsWith("/api/v1/me/billing/subscription")) {
      return Promise.resolve({
        subscription: {
          planKey: "SILVER", planDisplayName: "Premium", status: "ACTIVE", billingArrangement: "RECURRING",
          cancelAtPeriodEnd: false, currentPeriodEnd: "2027-01-04T12:00:00Z",
        },
        price: { planDisplayName: "Premium", amount: 3.99, currencyCode: "GBP", billingInterval: "MONTH", intervalCount: 1 },
      });
    }
    if (url.startsWith("/api/v1/feed/mine/replies")) {
      return Promise.resolve({
        items: [{ id: "r1", postId: "post-9", body: "Count me in", createdAt: "2026-10-02T10:00:00Z",
          post: { authorName: "Selam", excerpt: "Coffee on Sunday?" } }],
        nextCursor: null,
      });
    }
    if (url.startsWith("/api/v1/shop/seller/shops")) {
      return Promise.resolve([]);
    }
    return Promise.resolve({ items: [], nextCursor: null });
  });
  mockClient.post.mockResolvedValue({});
  mockClient.put.mockResolvedValue({});
  mockClient.patch.mockResolvedValue({});
  mockClient.delete.mockResolvedValue({});
}

beforeEach(() => {
  jest.clearAllMocks();
  mockDefaultResponses();
});

// The screen's first render pays a one-time module-load cost (feed, events,
// jobs, vehicles, … cards) that can exceed Jest's 5 s default on a cold or
// busy run. Pay it once up front and give each test headroom.
jest.setTimeout(15_000);

beforeAll(async () => {
  mockDefaultResponses();
  const view = await renderScreen();
  await screen.findByText("Hello Diaspora", {}, { timeout: 60_000 });
  await view.unmount();
}, 120_000);

describe("ProfileScreen", () => {
  it("renders identity, journey, stats, community pill, plan, communities and own posts", async () => {
    await renderScreen();

    await waitFor(
      () =>
        expect(mockClient.get).toHaveBeenCalledWith(
          "/api/v1/feed/mine?size=20",
          { authenticated: true },
        ),
      { timeout: 4000 },
    );
    expect(await screen.findAllByText("Amani Tesfaye", {}, { timeout: 4000 })).not.toHaveLength(0);
    expect(screen.getAllByText("@amani")).not.toHaveLength(0);
    // Origin first, then the city the member lives in.
    expect(await screen.findByText("Eritrea → Berlin")).toBeTruthy();
    expect(screen.getByText("Connecting the diaspora")).toBeTruthy();
    expect(await screen.findByLabelText("4 posts")).toBeTruthy();
    expect(await screen.findByLabelText("7 followers")).toBeTruthy();
    expect(screen.getByLabelText("3 following")).toBeTruthy();
    // Active-community pill under the handle, plus the Communities row.
    expect(screen.getAllByText("Eritreans in Germany")).toHaveLength(2);
    expect(await screen.findByText("Premium · Active")).toBeTruthy();
    expect(screen.getByText(/Renews .*2027.*3\.99\/month/)).toBeTruthy();
    // Intl compact notation: "12.9k" or "12.9K" depending on the ICU data.
    expect(await screen.findByText(/^12\.9k members$/i)).toBeTruthy();
    expect(await screen.findByText("Hello Diaspora", {}, { timeout: 4000 })).toBeTruthy();
  });

  it("opens the community switcher, settings, edit profile and a community", async () => {
    await renderScreen();
    await screen.findAllByText("Amani Tesfaye", {}, { timeout: 4000 });

    await fireEvent.press(screen.getByLabelText("Switch community"));
    expect(mockOpenCommunity).toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText("Settings"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/settings");
    await fireEvent.press(screen.getByLabelText("Edit profile"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/profile/edit");
    await fireEvent.press(screen.getByLabelText("Eritreans in Germany, home community"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/community/community-1");
  });

  it("shares a link to the profile", async () => {
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction" } as never);
    await renderScreen();
    await screen.findAllByText("Amani Tesfaye", {}, { timeout: 4000 });

    await fireEvent.press(screen.getByLabelText("Share profile"));
    expect(share).toHaveBeenCalledWith({
      message: "Find @amani on Diasporum.\ndiasporummobile://people/user-1",
    });
    share.mockRestore();
  });

  it("lists replies with the post they answer", async () => {
    await renderScreen();
    await screen.findByText("Hello Diaspora", {}, { timeout: 4000 });

    await fireEvent.press(screen.getByRole("tab", { name: "Replies" }));

    expect(await screen.findByText("Count me in", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText("Coffee on Sunday?")).toBeTruthy();
    await fireEvent.press(screen.getByText("Count me in"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/posts/post-9");
  });

  it("offers Sell when there are no listings", async () => {
    await renderScreen();
    await screen.findByText("Hello Diaspora", {}, { timeout: 4000 });

    await fireEvent.press(screen.getByRole("tab", { name: "Listings" }));

    expect(await screen.findByText("No listings yet", {}, { timeout: 4000 })).toBeTruthy();
    await fireEvent.press(screen.getByText("Open Sell"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/shop/seller");
  });

  it("opens People from the follower and following counts", async () => {
    await renderScreen();
    await fireEvent.press(await screen.findByLabelText("7 followers", {}, { timeout: 4000 }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/people");

    mockRouter.push.mockClear();
    await fireEvent.press(screen.getByLabelText("3 following"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/people");
  });

  it("shows a retryable error when a tab's first load fails", async () => {
    let failFeed = true;
    const base = mockClient.get.getMockImplementation()!;
    mockClient.get.mockImplementation((url: string, opts: unknown) =>
      failFeed && url.startsWith("/api/v1/feed/mine")
        ? Promise.reject(new Error("offline"))
        : base(url, opts),
    );

    await renderScreen();
    expect(
      await screen.findByText("Couldn't load your posts", {}, { timeout: 4000 }),
    ).toBeTruthy();

    failFeed = false;
    await fireEvent.press(screen.getByText("Try again"));
    expect(
      await screen.findByText("Hello Diaspora", {}, { timeout: 4000 }),
    ).toBeTruthy();
  });

  it("restores a post and alerts when deleting it fails", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    mockClient.delete.mockRejectedValueOnce(new Error("offline"));

    await renderScreen();
    await screen.findByText("Hello Diaspora", {}, { timeout: 4000 });

    await fireEvent.press(screen.getByLabelText("Post options"));
    await fireEvent.press(screen.getByLabelText("Delete post"));
    await fireEvent.press(screen.getByLabelText("Confirm delete"));

    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(
        "Couldn't delete post",
        "It has been restored. Please try again.",
      ),
    );
    expect(mockClient.delete).toHaveBeenCalledWith(
      "/api/v1/feed/posts/post-1",
      { authenticated: true },
    );
    expect(screen.getByText("Hello Diaspora")).toBeTruthy();
    alert.mockRestore();
  });

  it("removes a deleted post", async () => {
    await renderScreen();
    await screen.findByText("Hello Diaspora", {}, { timeout: 4000 });

    await fireEvent.press(screen.getByLabelText("Post options"));
    await fireEvent.press(screen.getByLabelText("Delete post"));
    await fireEvent.press(screen.getByLabelText("Confirm delete"));

    await waitFor(() =>
      expect(screen.queryByText("Hello Diaspora")).toBeNull(),
    );
    expect(mockClient.delete).toHaveBeenCalledWith(
      "/api/v1/feed/posts/post-1",
      { authenticated: true },
    );
  });
});
