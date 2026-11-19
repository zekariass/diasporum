import React from "react";
import { Alert } from "react-native";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import ProfileScreen from "@/features/profile/screens/profile-screen";
import type { FeedItem } from "@/features/feed/types/feed-types";
import type {
  JobCategory,
  JobItem,
  JobRow,
} from "@/features/jobs/types/job-types";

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

jest.mock("@/global.css", () => ({}));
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

const CATEGORY: JobCategory = {
  id: "category-1",
  countryId: null,
  parentId: null,
  categoryKey: "technology",
  categoryType: "JOB",
  displayName: "Technology",
  description: null,
  sortOrder: 1,
};

function makeJob(overrides: Partial<JobRow> = {}): JobRow {
  return {
    id: "job-1",
    countryId: "country-1",
    communityId: "community-1",
    visibilityScope: "COMMUNITY",
    employerUserId: "user-1",
    postedByUserId: "user-1",
    businessAccountId: null,
    businessId: null,
    sourceType: "EMPLOYER_DIRECT",
    sourceName: null,
    sourceUrl: null,
    employerName: "Diasporum",
    title: "Backend engineer",
    description: "Build community services",
    employmentType: "PERMANENT",
    workHoursType: "FULL_TIME",
    workSchedule: "DAY",
    workplaceType: "HYBRID",
    workplaceAddressId: null,
    salaryMin: "3000",
    salaryMax: "4500",
    salaryCurrency: "EUR",
    applicationMethod: "INTERNAL",
    applicationUrl: null,
    applicationsEnabled: true,
    contactEnabled: true,
    closesAt: "2027-12-31T23:59:59Z",
    status: "PUBLISHED",
    verifiedEmployer: false,
    createdAt: "2026-10-01T00:00:00Z",
    updatedAt: "2026-10-01T00:00:00Z",
    publishedAt: "2026-10-01T00:00:00Z",
    deletedAt: null,
    ...overrides,
  };
}

const JOB: JobItem = {
  job: makeJob(),
  categories: [CATEGORY],
  location: { city: "Frankfurt", region: "Hesse", formattedAddress: null },
  mediaIds: [],
  saved: false,
  canManage: true,
  myApplicationId: null,
  myApplicationStatus: null,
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
    if (url.startsWith("/api/v1/feed/mine")) {
      return Promise.resolve({ items: [POST], nextCursor: null, total: 4 });
    }
    if (url.startsWith("/api/v1/social/followers")) {
      return Promise.resolve({ items: [], total: 7, page: 0, size: 1 });
    }
    if (url.startsWith("/api/v1/social/following")) {
      return Promise.resolve({ items: [], total: 3, page: 0, size: 1 });
    }
    if (url.startsWith("/api/v1/me/jobs")) {
      return Promise.resolve({ items: [JOB], nextCursor: null });
    }
    if (url.startsWith("/api/v1/me/events")) {
      return Promise.resolve({ items: [], page: 0, size: 20 });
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
  it("renders identity, stats and the default Posts tab", async () => {
    await renderScreen();

    await waitFor(
      () =>
        expect(mockClient.get).toHaveBeenCalledWith(
          "/api/v1/feed/mine?size=20",
          { authenticated: true },
        ),
      { timeout: 4000 },
    );

    // Identity — display name also appears as the post author, so expect ≥1
    expect(
      await screen.findAllByText("Amani Tesfaye", {}, { timeout: 4000 }),
    ).not.toHaveLength(0);
    expect(screen.getByText("@amani")).toBeTruthy();
    expect(screen.getByText("Berlin")).toBeTruthy();
    expect(screen.getByText("Connecting the diaspora")).toBeTruthy();

    // Stats — real totals from the APIs ("4" shows in the stats row and
    // again as the "My Posts" section badge, so query all matches)
    expect(
      (await screen.findAllByText("4", {}, { timeout: 4000 })).length,
    ).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("7")).toBeTruthy(); // followers
    expect(screen.getByText("3")).toBeTruthy(); // following

    // Default tab content
    expect(
      await screen.findByText("Hello Diaspora", {}, { timeout: 4000 }),
    ).toBeTruthy();
    expect(screen.getByText("My Posts")).toBeTruthy();
  });

  it("opens edit profile, settings and the business workspace", async () => {
    await renderScreen();
    await screen.findByText("Amani Tesfaye", {}, { timeout: 4000 });

    await fireEvent.press(screen.getByLabelText("Edit profile"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/profile/edit");

    await fireEvent.press(screen.getByLabelText("Settings"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/settings/security");

    await fireEvent.press(screen.getByLabelText("Open Business Workspace"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/business");
  });

  it("lazy-loads the Jobs tab and renders the job listing", async () => {
    await renderScreen();
    await screen.findByText("Hello Diaspora", {}, { timeout: 4000 });

    expect(mockClient.get).not.toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/me/jobs"),
      expect.anything(),
    );

    await fireEvent.press(screen.getByRole("tab", { name: "Jobs" }));

    await waitFor(
      () =>
        expect(mockClient.get).toHaveBeenCalledWith("/api/v1/me/jobs?size=20", {
          authenticated: true,
        }),
      { timeout: 4000 },
    );
    expect(
      await screen.findByText("Backend engineer", {}, { timeout: 4000 }),
    ).toBeTruthy();
    expect(screen.getByText("My Jobs")).toBeTruthy();
  });

  it("requests media-filtered posts for the Media tab", async () => {
    await renderScreen();
    await screen.findByText("Hello Diaspora", {}, { timeout: 4000 });

    await fireEvent.press(screen.getByRole("tab", { name: "Media" }));

    await waitFor(
      () =>
        expect(mockClient.get).toHaveBeenCalledWith(
          "/api/v1/feed/mine?size=20&hasMedia=true",
          { authenticated: true },
        ),
      { timeout: 4000 },
    );
  });

  it("shows an empty state for a tab with no content", async () => {
    await renderScreen();
    await screen.findByText("Hello Diaspora", {}, { timeout: 4000 });

    await fireEvent.press(screen.getByRole("tab", { name: "Events" }));

    await waitFor(
      () =>
        expect(mockClient.get).toHaveBeenCalledWith(
          "/api/v1/me/events?role=organized&page=0&size=20",
          { authenticated: true },
        ),
      { timeout: 4000 },
    );
    expect(
      await screen.findByText("No events yet", {}, { timeout: 4000 }),
    ).toBeTruthy();
    // Empty state offers the existing creation flow.
    await fireEvent.press(screen.getByText("Create an event"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/events/create");
  });

  it("opens People from the follower and following counts", async () => {
    await renderScreen();
    await screen.findByText("7", {}, { timeout: 4000 });

    await fireEvent.press(screen.getByLabelText("7 followers"));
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
      await screen.findByText("Couldn't load my posts", {}, { timeout: 4000 }),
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
    // Count rolled back too (stats row + section header).
    expect(screen.getAllByText("4").length).toBeGreaterThanOrEqual(2);
    alert.mockRestore();
  });

  it("removes a deleted post and decrements the post count", async () => {
    await renderScreen();
    await screen.findByText("Hello Diaspora", {}, { timeout: 4000 });
    expect(screen.getAllByText("4").length).toBeGreaterThanOrEqual(2);

    await fireEvent.press(screen.getByLabelText("Post options"));
    await fireEvent.press(screen.getByLabelText("Delete post"));
    await fireEvent.press(screen.getByLabelText("Confirm delete"));

    await waitFor(() =>
      expect(screen.queryByText("Hello Diaspora")).toBeNull(),
    );
    expect(screen.queryAllByText("4")).toHaveLength(0);
    expect(mockClient.delete).toHaveBeenCalledWith(
      "/api/v1/feed/posts/post-1",
      { authenticated: true },
    );
  });
});
