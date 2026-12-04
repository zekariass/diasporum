/**
 * PostItem translation: the action-row language button opens the language
 * picker sheet, picking a language replaces the body with the translation,
 * and the caption toggles back to the original text.
 */

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { PostItem } from "@/features/feed/components/post-item";
import { ApiError } from "@/core/api/api-error";
import type { FeedItem } from "@/features/feed/types/feed-types";

const mockClient = {
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  delete: jest.fn(),
};

jest.setTimeout(20000);

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true },
}));
jest.mock("@/features/feed/components/media-image", () => ({
  MediaImage: () => null,
}));
// Avatar pulls in react-native-reanimated/worklets — no jest mock exists.
jest.mock("@/features/feed/components/avatar", () => ({
  Avatar: () => null,
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: {
      me: { id: "me" },
      profile: { displayName: "Me" },
      memberships: [],
      activeCommunityId: "k1",
    },
  }),
}));

const item: FeedItem = {
  itemId: "FEED_POST:p1",
  contentType: "GENERAL",
  sourceModule: "feed",
  sourceId: "p1",
  author: {
    id: "u2",
    username: "selam",
    displayName: "Selam T.",
    accountStatus: "ACTIVE",
    profileCompleted: true,
    avatarMediaId: null,
  },
  communityId: "k1",
  publishedAt: "2026-11-20T10:00:00Z",
  title: null,
  body: "Selam world",
  mediaIds: [],
  media: [],
  tags: [],
  commentCount: 0,
  reactionCount: 0,
  shareCount: 0,
  viewerReaction: null,
  viewed: false,
  saved: false,
  payload: {},
  targetMode: "SINGLE_COMMUNITY",
  targetCommunityIds: [],
  ctaLabel: null,
  ctaUrl: null,
};

const languages = {
  items: [
    { id: "l-en", languageCode: "en", displayName: "English", active: true, sortOrder: 1 },
    { id: "l-fr", languageCode: "fr", displayName: "French", active: true, sortOrder: 2 },
  ],
  total: 2,
  page: 0,
  size: 200,
};

const translation = {
  contentType: "FEED_POST",
  contentId: "p1",
  fieldName: "body",
  sourceLanguageCode: "am",
  targetLanguageCode: "fr",
  translatedText: "Bonjour le monde",
  provider: "google",
  cached: false,
};

function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <PostItem item={item} />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockClient.get.mockImplementation((path: string) => {
    if (path.startsWith("/api/v1/taxonomy/languages")) {
      return Promise.resolve(languages);
    }
    if (path === "/api/v1/me/settings") {
      return Promise.resolve({
        defaultCommunityId: null,
        activeCommunityId: "k1",
        preferredLanguageCode: "fr",
        theme: "system",
      });
    }
    return Promise.reject(new ApiError({ code: "NOT_FOUND", httpStatus: 404 }));
  });
  mockClient.post.mockImplementation((path: string, body: unknown) =>
    path === "/api/v1/translations"
      ? Promise.resolve(translation)
      : Promise.reject(new ApiError({ code: "NOT_FOUND", httpStatus: 404 })),
  );
});

describe("PostItem translation", () => {
  it("translates the body through the language picker sheet", async () => {
    await mount();
    expect(await screen.findByText("Selam world")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Translate post"));
    await fireEvent.press(await screen.findByLabelText("French"));

    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/translations",
        {
          contentType: "FEED_POST",
          contentId: "p1",
          targetLanguageCode: "fr",
          fieldName: "body",
        },
        { authenticated: true },
      ),
    );
    expect(await screen.findByText("Bonjour le monde")).toBeTruthy();
    expect(
      // Source language "am" is not in the mocked list, so the badge falls back to the raw code.
      screen.getByText("Posted in AM · Original"),
    ).toBeTruthy();
    expect(screen.queryByText("Selam world")).toBeNull();
  });

  it("toggles back to the original body", async () => {
    await mount();
    await fireEvent.press(screen.getByLabelText("Translate post"));
    await fireEvent.press(await screen.findByLabelText("French"));
    expect(await screen.findByText("Bonjour le monde")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Show original post"));

    expect(await screen.findByText("Selam world")).toBeTruthy();
    expect(screen.getByText("Show French translation")).toBeTruthy();
  });

  it("shows a themed alert when translation is unavailable", async () => {
    mockClient.post.mockRejectedValue(
      new ApiError({
        code: "SERVER_ERROR",
        httpStatus: 503,
        backendCode: "TRANSLATION_UNAVAILABLE",
      }),
    );
    await mount();
    await fireEvent.press(screen.getByLabelText("Translate post"));
    await fireEvent.press(await screen.findByLabelText("French"));

    // AppAlert dialog renders in place of the native gray alert.
    expect(await screen.findByText("Couldn't translate")).toBeTruthy();
    expect(
      screen.getByText("Translation isn't available right now."),
    ).toBeTruthy();
    expect(await screen.findByText("Selam world")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("OK"));
    await waitFor(() =>
      expect(screen.queryByText("Couldn't translate")).toBeNull(),
    );
  });
});
