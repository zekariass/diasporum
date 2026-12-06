/**
 * Post translation: one tap translates straight into the member's language,
 * long-press chooses another, the status line under the post says what is
 * happening (translating / translated / already in that language / failed with
 * Retry), and quick re-picks never show a stale language.
 */

import React from "react";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { PostItem } from "@/features/feed/components/post-item";
import {
  resetPostTranslationState,
  setPreferredTranslationLanguage,
  usePostTranslation,
} from "@/features/feed/hooks/use-post-translation";
import { ApiError } from "@/core/api/api-error";
import type { FeedItem } from "@/features/feed/types/feed-types";

const mockClient = {
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  delete: jest.fn(),
};
let mockUserId = "me";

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
jest.mock("@/features/feed/components/poll-card", () => ({
  PollCard: () => null,
}));
jest.mock("@/features/feed/components/avatar", () => ({
  Avatar: () => null,
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: {
      me: { id: mockUserId },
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
    { id: "l-am", languageCode: "am", displayName: "Amharic", active: true, sortOrder: 3 },
  ],
  total: 3,
  page: 0,
  size: 200,
};

function view(target: string, text: string, source: string | null = "am", field = "body") {
  return {
    contentType: "FEED_POST",
    contentId: "p1",
    fieldName: field,
    sourceLanguageCode: source,
    targetLanguageCode: target,
    translatedText: text,
    provider: "google",
    cached: false,
  };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    }}
  >
    {children}
  </SafeAreaProvider>
);

function mount(feedItem: FeedItem = item) {
  return render(<PostItem item={feedItem} />, { wrapper });
}

let preferred: string | null = "fr";

beforeEach(() => {
  jest.clearAllMocks();
  resetPostTranslationState();
  mockUserId = "me";
  preferred = "fr";
  mockClient.get.mockImplementation((path: string) => {
    if (path.startsWith("/api/v1/taxonomy/languages")) {
      return Promise.resolve(languages);
    }
    if (path === "/api/v1/me/settings") {
      return Promise.resolve({
        defaultCommunityId: null,
        activeCommunityId: "k1",
        preferredLanguageCode: preferred,
        theme: "system",
      });
    }
    return Promise.reject(new ApiError({ code: "NOT_FOUND", httpStatus: 404 }));
  });
  mockClient.post.mockImplementation((path: string, body: { targetLanguageCode: string }) =>
    path === "/api/v1/translations"
      ? Promise.resolve(view(body.targetLanguageCode, "Bonjour le monde"))
      : Promise.reject(new ApiError({ code: "NOT_FOUND", httpStatus: 404 })),
  );
});

const translateCalls = () =>
  mockClient.post.mock.calls.filter(([path]) => path === "/api/v1/translations");

describe("PostItem translation", () => {
  it("translates in one tap into the preferred language, without opening the sheet", async () => {
    await mount();
    expect(await screen.findByText("Selam world")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Translate post"));

    expect(await screen.findByText("Bonjour le monde")).toBeTruthy();
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/translations",
      {
        contentType: "FEED_POST",
        contentId: "p1",
        targetLanguageCode: "fr",
        fieldName: "body",
      },
      { authenticated: true },
    );
    expect(screen.queryByText("Translate to")).toBeNull();
    expect(screen.queryByText("Selam world")).toBeNull();
    // Language names come from the catalogue; "am" is Amharic.
    expect(await screen.findByText("Translated from Amharic")).toBeTruthy();
    expect(screen.getByLabelText("Show original post")).toBeTruthy();
  });

  it("shows a status line while translating", async () => {
    const pending = deferred<ReturnType<typeof view>>();
    mockClient.post.mockReturnValue(pending.promise);
    await mount();

    await fireEvent.press(screen.getByLabelText("Translate post"));

    expect(await screen.findByText("Translating to French…")).toBeTruthy();
    expect(screen.getByText("Selam world")).toBeTruthy();

    await act(async () => pending.resolve(view("fr", "Bonjour le monde")));
    expect(await screen.findByText("Bonjour le monde")).toBeTruthy();
    expect(screen.queryByText("Translating to French…")).toBeNull();
  });

  it("opens the language sheet when no language is known, with the member's language first", async () => {
    preferred = null;
    await mount();

    await fireEvent.press(screen.getByLabelText("Translate post"));

    expect(await screen.findByText("Translate to")).toBeTruthy();
    expect(translateCalls()).toHaveLength(0);
    await fireEvent.press(await screen.findByLabelText("Amharic"));
    await waitFor(() => expect(translateCalls()).toHaveLength(1));
    expect(translateCalls()[0][1]).toMatchObject({ targetLanguageCode: "am" });
  });

  it("long-press chooses another language and lists the preferred one first", async () => {
    await mount();
    await fireEvent(screen.getByLabelText("Translate post"), "longPress");

    expect(await screen.findByText("Your language")).toBeTruthy();
    expect(await screen.findByText("From your settings")).toBeTruthy();
    await fireEvent.press(await screen.findByLabelText("English"));

    await waitFor(() =>
      expect(translateCalls()[0][1]).toMatchObject({ targetLanguageCode: "en" }),
    );
  });

  it("toggles back to the original body and forth", async () => {
    await mount();
    await fireEvent.press(screen.getByLabelText("Translate post"));
    expect(await screen.findByText("Bonjour le monde")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Show original post"));
    expect(await screen.findByText("Selam world")).toBeTruthy();
    expect(screen.getByText("Showing original")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Show French translation"));
    expect(await screen.findByText("Bonjour le monde")).toBeTruthy();
    // Cached: no second request.
    expect(translateCalls()).toHaveLength(1);
  });

  it("says so when the post is already in that language", async () => {
    mockClient.post.mockImplementation(() =>
      Promise.resolve(view("fr", "Selam world", "fr")),
    );
    await mount();
    await fireEvent.press(screen.getByLabelText("Translate post"));

    expect(await screen.findByText("This post is already in French")).toBeTruthy();
    expect(screen.getByText("Selam world")).toBeTruthy();
    expect(screen.queryByLabelText("Show original post")).toBeNull();

    await fireEvent.press(screen.getByLabelText("Choose another language"));
    expect(await screen.findByText("Translate to")).toBeTruthy();
  });

  it("shows a failed row with Retry instead of a dialog, and retries", async () => {
    mockClient.post.mockRejectedValueOnce(
      new ApiError({ code: "NETWORK_ERROR", httpStatus: 0 }),
    );
    await mount();
    await fireEvent.press(screen.getByLabelText("Translate post"));

    expect(
      await screen.findByText("Couldn’t translate. Check your connection."),
    ).toBeTruthy();
    expect(screen.getByText("Selam world")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Retry translation"));
    expect(await screen.findByText("Bonjour le monde")).toBeTruthy();
    expect(translateCalls()).toHaveLength(2);
    expect(screen.queryByLabelText("Retry translation")).toBeNull();
  });

  it("explains when translation is unavailable", async () => {
    mockClient.post.mockRejectedValue(
      new ApiError({
        code: "SERVER_ERROR",
        httpStatus: 503,
        backendCode: "TRANSLATION_UNAVAILABLE",
      }),
    );
    await mount();
    await fireEvent.press(screen.getByLabelText("Translate post"));

    expect(
      await screen.findByText("Translation isn’t available right now."),
    ).toBeTruthy();
    expect(screen.getByText("Selam world")).toBeTruthy();
  });

  it.each([
    ["TEXT_TOO_LONG", 400, "This post is too long to translate.", false],
    ["RATE_LIMITED", 429, "You’ve reached the hourly translation limit. Try again later.", false],
    ["TRANSLATION_BUSY", 503, "Translation is busy. Try again in a moment.", true],
    ["TRANSLATION_TIMEOUT", 504, "Translating took too long. Try again.", true],
  ])("explains %s in the row (retry: %s)", async (backendCode, httpStatus, message, retry) => {
    mockClient.post.mockRejectedValue(
      new ApiError({ code: "SERVER_ERROR", httpStatus, backendCode }),
    );
    await mount();
    await fireEvent.press(screen.getByLabelText("Translate post"));

    expect(await screen.findByText(message)).toBeTruthy();
    expect(!!screen.queryByLabelText("Retry translation")).toBe(retry);
    // Tapping the action does not hammer the backend when retrying can't help.
    await fireEvent.press(screen.getByLabelText("Translate post"));
    expect(translateCalls()).toHaveLength(retry ? 2 : 1);
  });

  it("offers no translate action on polls", async () => {
    await mount({
      ...item,
      contentType: "POLL",
      payload: { poll: { id: "poll1" } },
    } as unknown as FeedItem);
    await waitFor(() => expect(screen.queryByLabelText("Translate post")).toBeNull());
  });
});

describe("usePostTranslation", () => {
  const fr = { id: "l-fr", languageCode: "fr", displayName: "French", active: true, sortOrder: 2 };
  const en = { id: "l-en", languageCode: "en", displayName: "English", active: true, sortOrder: 1 };

  it("keeps the latest pick when responses arrive out of order", async () => {
    const calls: Record<string, ReturnType<typeof deferred<ReturnType<typeof view>>>> = {
      fr: deferred(),
      en: deferred(),
    };
    mockClient.post.mockImplementation((_p: string, body: { targetLanguageCode: string }) =>
      calls[body.targetLanguageCode].promise,
    );
    const { result } = await renderHook(() => usePostTranslation("p1", "Selam world"), { wrapper });

    await act(() => result.current.select(fr));
    await act(() => result.current.select(en));
    expect(result.current.phase).toBe("loading");

    // English (the latest pick) answers first, French later.
    await act(async () => calls.en.resolve(view("en", "Hello world")));
    expect(result.current.phase).toBe("translated");
    expect(result.current.shownBody).toBe("Hello world");

    await act(async () => calls.fr.resolve(view("fr", "Bonjour le monde")));
    expect(result.current.selected).toBe("en");
    expect(result.current.shownBody).toBe("Hello world");
  });

  it("does not let a stale failure or spinner clear the latest request", async () => {
    const first = deferred<ReturnType<typeof view>>();
    const second = deferred<ReturnType<typeof view>>();
    mockClient.post
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);
    const { result } = await renderHook(() => usePostTranslation("p1", "Selam world"), { wrapper });

    await act(() => result.current.select(fr));
    await act(() => result.current.select(en));
    await act(async () => first.reject(new ApiError({ code: "NETWORK_ERROR", httpStatus: 0 })));
    // The older request failing must not surface an error or end loading.
    expect(result.current.phase).toBe("loading");
    expect(result.current.failure).toBeNull();

    await act(async () => second.resolve(view("en", "Hello world")));
    expect(result.current.phase).toBe("translated");
  });

  it("keys the result by the requested code even when the backend normalises it", async () => {
    mockClient.post.mockImplementation(() => Promise.resolve(view("pt", "Olá mundo")));
    const ptBr = { id: "l-pt", languageCode: "pt-BR", displayName: "Portuguese (Brazil)", active: true, sortOrder: 9 };
    const { result } = await renderHook(() => usePostTranslation("p1", "Selam world"), { wrapper });
    await act(async () => result.current.select(ptBr));
    await waitFor(() => expect(result.current.phase).toBe("translated"));
    expect(result.current.selected).toBe("pt-BR");
    expect(result.current.shownBody).toBe("Olá mundo");
  });

  it("ignores a cached translation once the post text changes", async () => {
    const { result, rerender } = await renderHook(
      ({ body }: { body: string }) => usePostTranslation("p1", body),
      { wrapper, initialProps: { body: "Selam world" } },
    );
    await act(async () => result.current.select(fr));
    await waitFor(() => expect(result.current.phase).toBe("translated"));

    await rerender({ body: "Selam world, edited" });
    expect(result.current.phase).toBe("idle");
    expect(result.current.shownBody).toBe("Selam world, edited");
  });

  it("translates the title together with the body", async () => {
    mockClient.post.mockImplementation(
      (_p: string, body: { targetLanguageCode: string; fieldName: string }) =>
        Promise.resolve(
          view(
            body.targetLanguageCode,
            body.fieldName === "title" ? "Titre" : "Bonjour le monde",
            "am",
            body.fieldName,
          ),
        ),
    );
    const { result } = await renderHook(() => usePostTranslation("p1", "Selam world", "Selam"), {
      wrapper,
    });
    await act(async () => result.current.select(fr));
    await waitFor(() => expect(result.current.phase).toBe("translated"));
    expect(result.current.shownTitle).toBe("Titre");
    expect(translateCalls().map(([, b]) => b.fieldName).sort()).toEqual(["body", "title"]);

    await act(() => result.current.toggleOriginal());
    expect(result.current.shownTitle).toBe("Selam");
  });

  it("keeps the body translation when only the title fails", async () => {
    mockClient.post.mockImplementation(
      (_p: string, body: { targetLanguageCode: string; fieldName: string }) =>
        body.fieldName === "title"
          ? Promise.reject(new ApiError({ code: "SERVER_ERROR", httpStatus: 500 }))
          : Promise.resolve(view(body.targetLanguageCode, "Bonjour le monde")),
    );
    const { result } = await renderHook(() => usePostTranslation("p1", "Selam world", "Selam"), {
      wrapper,
    });
    await act(async () => result.current.select(fr));
    await waitFor(() => expect(result.current.phase).toBe("translated"));
    expect(result.current.shownBody).toBe("Bonjour le monde");
    expect(result.current.shownTitle).toBe("Selam");
  });

  it("forgets the previous account's language when someone else signs in", async () => {
    setPreferredTranslationLanguage("fr", "me");
    const first = await renderHook(() => usePostTranslation("p1", "Selam world"), { wrapper });
    expect(first.result.current.selected).toBe("fr");
    await first.unmount();

    mockUserId = "someone-else";
    const second = await renderHook(() => usePostTranslation("p1", "Selam world"), { wrapper });
    // Press translates into *their* preferred language, not the old pick.
    preferred = "en";
    await act(async () => second.result.current.press());
    await waitFor(() => expect(translateCalls()).toHaveLength(1));
    expect(translateCalls()[0][1]).toMatchObject({ targetLanguageCode: "en" });
    expect(second.result.current.selected).toBe("en");
  });

  it("fetches the language catalogue once for many rows", async () => {
    const a = await renderHook(() => usePostTranslation("p1", "Selam world"), { wrapper });
    const b = await renderHook(() => usePostTranslation("p2", "Another post"), { wrapper });
    await act(() => a.result.current.loadLanguages());
    await act(() => b.result.current.loadLanguages());
    await waitFor(() => expect(b.result.current.languages).not.toBeNull());
    const catalogueCalls = mockClient.get.mock.calls.filter(([p]) =>
      String(p).startsWith("/api/v1/taxonomy/languages"),
    );
    expect(catalogueCalls).toHaveLength(1);
  });
});
