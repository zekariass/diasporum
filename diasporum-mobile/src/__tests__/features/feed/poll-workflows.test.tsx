import React from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiError } from "@/core/api/api-error";
import CreatePostScreen from "@/features/feed/screens/create-post-screen";
import EditPostScreen from "@/features/feed/screens/edit-post-screen";
import HomeFeedScreen from "@/features/feed/screens/home-feed-screen";
import PostDetailScreen from "@/features/feed/screens/post-detail-screen";
import type { FeedItem, Poll, PostRow } from "@/features/feed/types/feed-types";

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
};
const mockApiClient = {
  get: jest.fn(),
  post: jest.fn(),
  delete: jest.fn(),
};
const mockSafeBack = jest.fn();
let mockParams: Record<string, string> = {};
let mockSession = defaultSession();

const mockFeedApi = {
  communityDetail: jest.fn(),
  communityContext: jest.fn(),
  feedCategories: jest.fn(),
  createPoll: jest.fn(),
  getPost: jest.fn(),
  getPoll: jest.fn(),
  updatePoll: jest.fn(),
  updatePost: jest.fn(),
  vote: jest.fn(),
  closePoll: jest.fn(),
  reportPost: jest.fn(),
  comments: jest.fn(),
  comment: jest.fn(),
  deleteComment: jest.fn(),
  authorSummaries: jest.fn(),
  react: jest.fn(),
  unreact: jest.fn(),
  save: jest.fn(),
  unsave: jest.fn(),
  sharePost: jest.fn(),
  postStats: jest.fn(() => Promise.reject(new Error("not under test"))),
};

const mockCategories = [
  {
    id: "cat-general",
    countryId: "country-1",
    name: "General",
    slug: "general",
    description: null,
    colorToken: "slate",
    iconKey: "chatbubbles-outline",
    sortOrder: 1,
    active: true,
    categoryCode: "GENERAL",
  },
  {
    id: "cat-help",
    countryId: "country-1",
    name: "Help",
    slug: "help",
    description: null,
    colorToken: "teal",
    iconKey: "hand-left-outline",
    sortOrder: 3,
    active: true,
    categoryCode: "HELP",
  },
  {
    id: "cat-poll",
    countryId: "country-1",
    name: "Poll",
    slug: "poll",
    description: null,
    colorToken: "amber",
    iconKey: "stats-chart-outline",
    sortOrder: 4,
    active: true,
    categoryCode: "POLL",
  },
];

const mockFeedState = {
  items: [] as FeedItem[],
  categories: mockCategories as never[],
  categoryId: null,
  postType: null,
  loading: false,
  refreshing: false,
  loadingMore: false,
  error: null,
  updatePost: jest.fn(),
  deletePost: jest.fn(() => Promise.resolve(true)),
  react: jest.fn(),
  toggleSave: jest.fn(),
  loadMore: jest.fn(),
  refresh: jest.fn(),
  setCategory: jest.fn(),
  setPostType: jest.fn(),
};

jest.mock("@/global.css", () => ({}));
jest.mock("@/core/navigation/safe-back", () => ({
  safeBack: () => mockSafeBack(),
}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 1 },
}));
jest.mock("@react-native-community/datetimepicker", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("expo-router", () => ({
  get router() {
    return mockRouter;
  },
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  useFocusEffect: jest.fn(),
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockApiClient, session: mockSession }),
}));
jest.mock("@/features/feed/services/feed-api", () => ({
  createFeedApi: () => mockFeedApi,
}));
jest.mock("@/features/feed/hooks/use-feed", () => ({
  useFeed: () => mockFeedState,
}));
jest.mock("@/features/feed/components/feed-header", () => ({
  FeedHeader: () => null,
}));
jest.mock("@/features/feed/components/community-drawer", () => ({
  CommunityDrawer: () => null,
}));
jest.mock("@/features/feed/components/composer-bar", () => ({
  ComposerBar: () => null,
}));
jest.mock("@/features/feed/components/media-image", () => ({
  MediaImage: () => null,
}));

function defaultSession() {
  return {
    me: { id: "user-1", email: "sara@example.com" },
    profile: { displayName: "Sara T.", username: "sara", avatarMediaId: null },
    memberships: [{ communityId: "community-1", role: "MEMBER" }],
    activeCommunityId: "community-1",
  };
}

function makePoll(overrides: Partial<Poll> = {}): Poll {
  return {
    postId: "post-1",
    question: "Which venue?",
    status: "ACTIVE",
    closesAt: null,
    closedAt: null,
    allowMultiple: false,
    anonymousVoting: false,
    maxOptions: 10,
    resultsVisibility: "IMMEDIATE",
    resultsVisible: true,
    totalVoters: 0,
    totalVotes: 0,
    myVotes: [],
    options: [
      {
        id: "option-1",
        text: "Hall",
        sortOrder: 0,
        voteCount: 0,
        percentage: 0,
      },
      {
        id: "option-2",
        text: "Park",
        sortOrder: 1,
        voteCount: 0,
        percentage: 0,
      },
    ],
    ...overrides,
  };
}

function makePost(overrides: Partial<PostRow> = {}): PostRow {
  return {
    id: "post-1",
    authorId: "user-1",
    communityId: "community-1",
    countryId: "country-1",
    postType: "POLL",
    status: "PUBLISHED",
    scope: "COMMUNITY",
    title: null,
    body: "Which venue?",
    linkUrl: null,
    categoryId: "category-1",
    commentsEnabled: true,
    commentCount: 0,
    reactionCount: 0,
    shareCount: 0,
    publishedAt: "2026-11-03T10:00:00Z",
    createdAt: "2026-11-03T10:00:00Z",
    targetMode: "SINGLE_COMMUNITY",
    ctaLabel: null,
    ctaUrl: null,
    sponsored: false,
    ...overrides,
  };
}

function makeFeedItem(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    itemId: "FEED_POST:post-1",
    contentType: "POLL",
    sourceModule: "feed",
    sourceId: "post-1",
    author: {
      id: "user-1",
      username: "sara",
      displayName: "Sara T.",
      accountStatus: "ACTIVE",
      profileCompleted: true,
      avatarMediaId: null,
    },
    communityId: "community-1",
    publishedAt: "2026-11-03T10:00:00Z",
    title: null,
    body: "Which venue?",
    mediaIds: [],
    commentCount: 0,
    reactionCount: 0,
    shareCount: 0,
    viewerReaction: null,
    viewed: false,
    saved: false,
    payload: {
      categoryId: "category-1",
      categoryName: "Social",
      poll: makePoll(),
    },
    media: [],
    tags: [],
    targetMode: "SINGLE_COMMUNITY",
    targetCommunityIds: [],
    ctaLabel: null,
    ctaUrl: null,
    ...overrides,
  };
}

function mount(component: React.ReactElement) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      {component}
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockApiClient.get.mockResolvedValue({
    following: false,
    followedBy: false,
    mutual: false,
    friends: false,
    blockedByMe: false,
  });
  mockApiClient.post.mockResolvedValue({});
  mockApiClient.delete.mockResolvedValue({});
  mockParams = {};
  mockSession = defaultSession();
  mockFeedState.items = [makeFeedItem()];
  mockFeedApi.communityDetail.mockResolvedValue({
    destinationCountryId: "country-1",
  });
  mockFeedApi.communityContext.mockResolvedValue({
    communityId: "community-1",
    name: "Community",
    destinationCountryId: "country-1",
  });
  mockFeedApi.feedCategories.mockResolvedValue({
    items: [
      {
        id: "category-1",
        countryId: "country-1",
        name: "Social",
        slug: "social",
        active: true,
      },
      {
        id: "category-2",
        countryId: "country-1",
        name: "Archived",
        slug: "archived",
        active: false,
      },
    ],
  });
  mockFeedApi.createPoll.mockResolvedValue(makePoll());
  mockFeedApi.getPost.mockResolvedValue({
    post: makePost(),
    media: [],
    tags: [],
    viewerReaction: null,
    saved: false,
  });
  mockFeedApi.react.mockResolvedValue(undefined);
  mockFeedApi.unreact.mockResolvedValue(undefined);
  mockFeedApi.save.mockResolvedValue(undefined);
  mockFeedApi.unsave.mockResolvedValue(undefined);
  mockFeedApi.sharePost.mockResolvedValue({ shareCount: 1 });
  mockFeedApi.deleteComment.mockResolvedValue(undefined);
  mockFeedApi.getPoll.mockResolvedValue(makePoll());
  mockFeedApi.updatePoll.mockResolvedValue(
    makePoll({ question: "Updated question?" }),
  );
  mockFeedApi.updatePost.mockResolvedValue(makePost());
  mockFeedApi.vote.mockResolvedValue(
    makePoll({ myVotes: ["option-1"], totalVoters: 1, totalVotes: 1 }),
  );
  mockFeedApi.closePoll.mockResolvedValue(
    makePoll({ status: "CLOSED", closedAt: "2026-11-03T12:00:00Z" }),
  );
  mockFeedApi.reportPost.mockResolvedValue({ reportId: "report-1" });
  mockFeedApi.comments.mockResolvedValue({ items: [], nextCursor: null });
  mockFeedApi.authorSummaries.mockResolvedValue([]);
});

afterEach(() => jest.restoreAllMocks());

describe("Poll creation and deep link", () => {
  it("opens directly in Poll mode and submits the complete typed request", async () => {
    mockParams = { mode: "poll" };
    await mount(<CreatePostScreen />);

    // Categories live in the OptionPicker bottom sheet — open it, verify only
    // the active category is listed, and pick it.
    await fireEvent.press(await screen.findByRole("combobox"));
    expect(await screen.findByLabelText("Social")).toBeTruthy();
    expect(screen.queryByLabelText("Archived")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Social"));
    await fireEvent.changeText(
      screen.getByLabelText("Question (required)"),
      "  Which venue?  ",
    );
    await fireEvent.changeText(
      screen.getByLabelText("Option 1 (required)"),
      " Hall ",
    );
    await fireEvent.changeText(
      screen.getByLabelText("Option 2 (required)"),
      " Park ",
    );
    // Voting rules live inside the collapsed "Poll settings" section.
    await fireEvent.press(screen.getByLabelText("Poll settings"));
    await fireEvent(
      screen.getByLabelText("Multiple selections"),
      "valueChange",
      true,
    );
    await fireEvent.press(screen.getByLabelText("Results immediately"));
    await fireEvent.press(screen.getByLabelText("Publish poll"));

    await waitFor(() =>
      expect(mockFeedApi.createPoll).toHaveBeenCalledWith(
        expect.objectContaining({
          communityId: "community-1",
          categoryId: "category-1",
          question: "Which venue?",
          options: ["Hall", "Park"],
          maxOptions: 20,
          allowMultiple: true,
          anonymousVoting: false,
          resultsVisibility: "IMMEDIATE",
        }),
      ),
    );
    await waitFor(() => expect(mockSafeBack).toHaveBeenCalled());
  });

  it("blocks creation without a FEED category", async () => {
    // The form auto-defaults to the first active category, so "no category"
    // means the community has none available.
    mockFeedApi.feedCategories.mockResolvedValue({ items: [] });
    mockParams = { mode: "poll" };
    await mount(<CreatePostScreen />);

    expect(
      await screen.findByText("No active FEED categories are available."),
    ).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText("Question (required)"),
      "Which venue?",
    );
    await fireEvent.changeText(
      screen.getByLabelText("Option 1 (required)"),
      "Hall",
    );
    await fireEvent.changeText(
      screen.getByLabelText("Option 2 (required)"),
      "Park",
    );

    // The publish button stays disabled while the required category is unset.
    expect(screen.getByLabelText("Publish poll")).not.toBeEnabled();
    expect(mockFeedApi.createPoll).not.toHaveBeenCalled();
  });

  it("retains entered values after a failed creation", async () => {
    mockParams = { mode: "poll" };
    mockFeedApi.createPoll.mockRejectedValue(new Error("network"));
    await mount(<CreatePostScreen />);

    await fireEvent.press(await screen.findByRole("combobox"));
    await fireEvent.press(await screen.findByLabelText("Social"));
    await fireEvent.changeText(
      screen.getByLabelText("Question (required)"),
      "Keep this question",
    );
    await fireEvent.changeText(
      screen.getByLabelText("Option 1 (required)"),
      "Hall",
    );
    await fireEvent.changeText(
      screen.getByLabelText("Option 2 (required)"),
      "Park",
    );
    await fireEvent.press(screen.getByLabelText("Publish poll"));

    expect(await screen.findByText("Failed to post.")).toBeTruthy();
    expect(screen.getByLabelText("Question (required)").props.value).toBe(
      "Keep this question",
    );
    expect(screen.getByLabelText("Option 1 (required)").props.value).toBe(
      "Hall",
    );
    expect(mockSafeBack).not.toHaveBeenCalled();
  });
});

describe("Poll editing", () => {
  beforeEach(() => {
    mockParams = { id: "post-1" };
  });

  it("loads Poll detail and saves question and configuration before votes", async () => {
    await mount(<EditPostScreen />);

    expect(await screen.findByText("Edit poll")).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText("Question (required)"),
      "Updated question?",
    );
    await fireEvent.press(screen.getByLabelText("Save changes"));

    await waitFor(() =>
      expect(mockFeedApi.updatePoll).toHaveBeenCalledWith(
        "post-1",
        expect.objectContaining({
          question: "Updated question?",
          options: ["Hall", "Park"],
          maxOptions: 10,
        }),
      ),
    );
    expect(mockFeedApi.getPoll).toHaveBeenCalledWith("post-1");
    expect(await screen.findByText("Saved ✓")).toBeTruthy();
    await waitFor(() => expect(mockSafeBack).toHaveBeenCalled(), {
      timeout: 2000,
    });
  });

  it("omits locked options and policies after the first vote", async () => {
    mockFeedApi.getPoll.mockResolvedValue(
      makePoll({ totalVoters: 1, totalVotes: 1 }),
    );
    await mount(<EditPostScreen />);

    expect(await screen.findByText(/locked after the first vote/)).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText("Question (required)"),
      "Question only",
    );
    await fireEvent.press(screen.getByLabelText("Save changes"));

    await waitFor(() => expect(mockFeedApi.updatePoll).toHaveBeenCalled());
    const request = mockFeedApi.updatePoll.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(request.question).toBe("Question only");
    expect(request).not.toHaveProperty("options");
    expect(request).not.toHaveProperty("allowMultiple");
    await waitFor(() => expect(mockSafeBack).toHaveBeenCalled(), {
      timeout: 2000,
    });
  });

  it("locks configuration after an authoritative conflict when results hid prior votes", async () => {
    mockFeedApi.getPoll.mockResolvedValue(
      makePoll({
        resultsVisible: false,
        totalVoters: null,
        totalVotes: null,
      }),
    );
    mockFeedApi.updatePoll.mockRejectedValue(
      new ApiError({
        code: "VALIDATION_ERROR",
        httpStatus: 409,
        userMessage: "Options are locked after voting starts.",
      }),
    );
    await mount(<EditPostScreen />);

    await screen.findByText("Edit poll");
    await fireEvent.press(screen.getByLabelText("Save changes"));

    expect(
      await screen.findByText("Options are locked after voting starts."),
    ).toBeTruthy();
    expect(screen.getByText(/locked after the first vote/)).toBeTruthy();
    expect(screen.getByLabelText("Option 1 (required)")).not.toBeEnabled();
  });

  it("makes closed Polls read-only and hides saving", async () => {
    mockFeedApi.getPoll.mockResolvedValue(makePoll({ status: "CLOSED" }));
    await mount(<EditPostScreen />);

    expect(
      await screen.findByText("Closed or expired polls are read-only."),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Save changes")).toBeNull();
    expect(mockFeedApi.updatePoll).not.toHaveBeenCalled();
  });

  it("allows a matching community moderator to edit another author's Poll", async () => {
    mockSession = {
      ...defaultSession(),
      memberships: [{ communityId: "community-1", role: "COMMUNITY_ADMIN" }],
    };
    mockFeedApi.getPost.mockResolvedValue({
      post: makePost({ authorId: "author-2" }),
      media: [],
      tags: [],
    });
    await mount(<EditPostScreen />);

    expect(await screen.findByText("Edit poll")).toBeTruthy();
    expect(screen.queryByText("You can only edit your own posts.")).toBeNull();
  });
});

describe("Feed Poll workflows", () => {
  it("uses a distinct Poll card without like or reply actions", async () => {
    await mount(<HomeFeedScreen />);

    expect(screen.getByTestId("poll-post-card")).toBeTruthy();
    expect(screen.getByText("Community poll")).toBeTruthy();
    expect(screen.queryByLabelText("Like")).toBeNull();
    expect(screen.queryByLabelText("0 replies")).toBeNull();
    expect(screen.getByLabelText("Share post")).toBeTruthy();
    // Save sits inline next to Share in the action row.
    expect(screen.getByLabelText("Save post")).toBeTruthy();
    expect(mockFeedState.react).not.toHaveBeenCalled();
  });

  it("keeps like and reply actions on ordinary posts", async () => {
    mockFeedState.items = [
      makeFeedItem({
        contentType: "GENERAL",
        body: "A regular community update",
        payload: { categoryName: "Social" },
      }),
    ];
    await mount(<HomeFeedScreen />);

    expect(screen.getByTestId("post-card")).toBeTruthy();
    expect(screen.getByLabelText("Like")).toBeTruthy();
    expect(screen.getByLabelText("0 replies")).toBeTruthy();
  });

  it("renders a Poll once and applies vote responses in place", async () => {
    await mount(<HomeFeedScreen />);

    expect(screen.getAllByText("Which venue?")).toHaveLength(1);
    await fireEvent.press(screen.getByLabelText("Hall"));
    await fireEvent.press(screen.getByLabelText("Submit vote"));

    await waitFor(() =>
      expect(mockFeedApi.vote).toHaveBeenCalledWith("option-1", false),
    );
    expect(mockFeedState.updatePost).toHaveBeenCalledWith("post-1", {
      payload: expect.objectContaining({
        poll: expect.objectContaining({ myVotes: ["option-1"] }),
      }),
    });
    expect(mockFeedState.refresh).not.toHaveBeenCalled();
  });

  it("filters the feed by category from the chip row instead of opening the composer", async () => {
    await mount(<HomeFeedScreen />);
    await fireEvent.press(screen.getByLabelText("Poll"));
    await waitFor(() =>
      expect(mockFeedState.setCategory).toHaveBeenCalledWith("cat-poll"),
    );
    expect(mockRouter.push).not.toHaveBeenCalledWith(
      "/(app)/posts/create?categoryCode=POLL",
    );
    await fireEvent.press(screen.getByLabelText("Help"));
    await waitFor(() =>
      expect(mockFeedState.setCategory).toHaveBeenCalledWith("cat-help"),
    );
  });

  it("requires confirmation before closing and updates the existing Feed item", async () => {
    await mount(<HomeFeedScreen />);

    await fireEvent.press(screen.getByLabelText("Post options"));
    await fireEvent.press(screen.getByLabelText("Close poll"));
    expect(
      screen.getByText("Close this poll? This cannot be undone."),
    ).toBeTruthy();
    expect(mockFeedApi.closePoll).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText("Confirm close poll"));

    await waitFor(() =>
      expect(mockFeedApi.closePoll).toHaveBeenCalledWith("post-1"),
    );
    expect(mockFeedState.updatePost).toHaveBeenCalledWith("post-1", {
      payload: expect.objectContaining({
        poll: expect.objectContaining({ status: "CLOSED" }),
      }),
    });
  });

  it("requires confirmation before deleting through the existing post workflow", async () => {
    await mount(<HomeFeedScreen />);

    await fireEvent.press(screen.getByLabelText("Post options"));
    await fireEvent.press(screen.getByLabelText("Delete post"));
    expect(mockFeedState.deletePost).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText("Confirm delete"));

    expect(mockFeedState.deletePost).toHaveBeenCalledWith("post-1");
  });

  it("offers reporting to non-owners through shared moderation reasons", async () => {
    const item = makeFeedItem();
    mockFeedState.items = [
      { ...item, author: item.author && { ...item.author, id: "author-2" } },
    ];
    await mount(<HomeFeedScreen />);

    await fireEvent.press(screen.getByLabelText("Post options"));
    expect(screen.queryByLabelText("Close poll")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Report poll"));
    // The reason sheet lists every reason in readable words (no 3-button cap).
    expect(screen.getByLabelText("Something else")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Scam or fraud"));
    await fireEvent.press(screen.getByLabelText("Send report"));

    await waitFor(() =>
      expect(mockFeedApi.reportPost).toHaveBeenCalledWith("post-1", {
        reason: "SCAM",
      }),
    );
  });
});

describe("Poll detail workflows", () => {
  beforeEach(() => {
    mockParams = { id: "post-1" };
  });

  it("loads Poll detail, preserves comments and submits votes", async () => {
    await mount(<PostDetailScreen />);

    expect(await screen.findByText("Which venue?")).toBeTruthy();
    expect(screen.getByText("No replies yet. Be the first.")).toBeTruthy();
    expect(mockFeedApi.getPoll).toHaveBeenCalledWith("post-1");
    await fireEvent.press(screen.getByLabelText("Hall"));
    await fireEvent.press(screen.getByLabelText("Submit vote"));

    await waitFor(() =>
      expect(mockFeedApi.vote).toHaveBeenCalledWith("option-1", false),
    );
  });

  it("does not request Poll detail for an ordinary post", async () => {
    mockFeedApi.getPost.mockResolvedValue({
      post: makePost({ postType: "GENERAL", body: "Ordinary body" }),
      media: [],
      tags: [],
      viewerReaction: null,
      saved: false,
    });
    await mount(<PostDetailScreen />);

    expect(await screen.findByText("Ordinary body")).toBeTruthy();
    expect(mockFeedApi.getPoll).not.toHaveBeenCalled();
    expect(screen.queryByTestId("poll-card")).toBeNull();
  });
});

describe("Post detail engagement", () => {
  beforeEach(() => {
    mockParams = { id: "post-1" };
  });

  /** Someone else's post: your own also shows its counts in a stats banner. */
  const theirPost = (overrides: Partial<PostRow>) =>
    makePost({ postType: "GENERAL", authorId: "author-9", ...overrides });

  const makeDetail = (post: PostRow) => ({
    post,
    media: [],
    tags: [],
    viewerReaction: null as "LIKE" | null,
    saved: false,
  });

  it("toggles like and updates the reaction count optimistically", async () => {
    mockFeedApi.getPost.mockResolvedValue(
      makeDetail(theirPost({ reactionCount: 3 })),
    );
    await mount(<PostDetailScreen />);
    expect(await screen.findByText("3")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Like"));
    await waitFor(() =>
      expect(mockFeedApi.react).toHaveBeenCalledWith("post-1", "LIKE"),
    );
    expect(await screen.findByText("4")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Unlike"));
    await waitFor(() =>
      expect(mockFeedApi.unreact).toHaveBeenCalledWith("post-1"),
    );
    expect(await screen.findByText("3")).toBeTruthy();
  });

  it("keeps the stats banner on your own post in step with the action row", async () => {
    mockFeedApi.getPost.mockResolvedValue(
      makeDetail(makePost({ postType: "GENERAL", reactionCount: 3 })),
    );
    await mount(<PostDetailScreen />);
    expect(await screen.findAllByText("3")).toHaveLength(2);

    await fireEvent.press(screen.getByLabelText("Like"));
    expect(await screen.findAllByText("4")).toHaveLength(2);
  });

  it("rolls back the reaction when the API call fails", async () => {
    mockFeedApi.getPost.mockResolvedValue(
      makeDetail(theirPost({ reactionCount: 2 })),
    );
    mockFeedApi.react.mockRejectedValue(new Error("network"));
    await mount(<PostDetailScreen />);
    expect(await screen.findByText("2")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Like"));
    await waitFor(() => expect(mockFeedApi.react).toHaveBeenCalled());
    expect(await screen.findByText("2")).toBeTruthy();
    expect(screen.getByLabelText("Like")).toBeTruthy();
  });

  it("toggles save state", async () => {
    mockFeedApi.getPost.mockResolvedValue(
      makeDetail(makePost({ postType: "GENERAL" })),
    );
    await mount(<PostDetailScreen />);

    // Save sits inline in the action row (the ⋯ menu stays closed here).
    await fireEvent.press(await screen.findByLabelText("Save post"));
    await waitFor(() =>
      expect(mockFeedApi.save).toHaveBeenCalledWith("post-1"),
    );

    await fireEvent.press(await screen.findByLabelText("Unsave post"));
    await waitFor(() =>
      expect(mockFeedApi.unsave).toHaveBeenCalledWith("post-1"),
    );
  });

  it("resolves the post author name from summaries, thread-style (no @handle)", async () => {
    mockFeedApi.getPost.mockResolvedValue(
      makeDetail(makePost({ postType: "GENERAL", authorId: "author-9" })),
    );
    mockFeedApi.authorSummaries.mockResolvedValue([
      {
        id: "author-9",
        username: "amsel",
        displayName: "Amsel K.",
        accountStatus: "ACTIVE",
        profileCompleted: true,
        avatarMediaId: null,
      },
    ]);
    await mount(<PostDetailScreen />);

    expect(await screen.findByText("Amsel K.")).toBeTruthy();
    expect(screen.getByLabelText("View Amsel K.'s profile")).toBeTruthy();
    expect(screen.queryByText(/@amsel/)).toBeNull();
  });

  it("posts a comment and bumps the comment count", async () => {
    mockFeedApi.getPost.mockResolvedValue(
      makeDetail(
        theirPost({ commentCount: 2, body: "Hello" }),
      ),
    );
    mockFeedApi.comment.mockResolvedValue({
      id: "c-9",
      postId: "post-1",
      authorId: "user-1",
      parentCommentId: null,
      body: "Nice post",
      createdAt: "2026-11-03T11:00:00Z",
    });
    await mount(<PostDetailScreen />);
    expect(await screen.findByText("2")).toBeTruthy();

    await fireEvent.changeText(
      screen.getByPlaceholderText("Add a reply…"),
      "Nice post",
    );
    await fireEvent.press(screen.getByLabelText("Send comment"));
    await waitFor(() =>
      expect(mockFeedApi.comment).toHaveBeenCalledWith(
        "post-1",
        "Nice post",
        undefined,
      ),
    );
    expect(await screen.findByText("3")).toBeTruthy();
  });
});
