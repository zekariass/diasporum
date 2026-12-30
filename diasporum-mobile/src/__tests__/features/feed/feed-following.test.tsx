/**
 * useFeed: the Following mode reads /feed/following (no community/category
 * filter), an optimistic delete is rolled back when the request fails, and
 * peekNewer finds newer posts without changing the list.
 */

import { act, renderHook, waitFor } from "@testing-library/react-native";

import { useFeed } from "@/features/feed/hooks/use-feed";
import { publishPostCreated } from "@/features/feed/utils/feed-updates";

// One stable client, as in the app: it is what feed updates are keyed on.
const mockApiClient = {};

const mockFeedApi = {
  communityFeed: jest.fn(),
  followingFeed: jest.fn(),
  communityContext: jest.fn(() =>
    Promise.resolve({ communityId: "k1", name: "K", destinationCountryId: "c1" }),
  ),
  feedCategories: jest.fn(() => Promise.resolve({ items: [] })),
  deletePost: jest.fn(),
};

jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockApiClient, session: { activeCommunityId: "k1", me: { id: "me" } } }),
}));
jest.mock("@/features/feed/services/feed-api", () => ({ createFeedApi: () => mockFeedApi }));

const item = (id: string) => ({
  itemId: `FEED_POST:${id}`,
  sourceId: id,
  contentType: "GENERAL",
  body: id,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockFeedApi.communityFeed.mockResolvedValue({ items: [item("a"), item("b")], nextCursor: null });
  mockFeedApi.followingFeed.mockResolvedValue({ items: [item("f1")], nextCursor: null });
});

describe("useFeed", () => {
  it("switches to the Following feed", async () => {
    const { result } = await renderHook(() => useFeed());
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    await act(async () => result.current.setMode("FOLLOWING"));
    await waitFor(() => expect(result.current.items.map((i) => i.sourceId)).toEqual(["f1"]));
    expect(mockFeedApi.followingFeed).toHaveBeenCalledWith(undefined);
    expect(result.current.mode).toBe("FOLLOWING");
  });

  it("filters to polls or help posts server-side and back to everything", async () => {
    const { result } = await renderHook(() => useFeed());
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    mockFeedApi.communityFeed.mockResolvedValueOnce({ items: [item("poll1")], nextCursor: null });
    await act(async () => result.current.setPostType("POLL"));
    await waitFor(() => expect(result.current.items.map((i) => i.sourceId)).toEqual(["poll1"]));
    expect(result.current.postType).toBe("POLL");
    expect(mockFeedApi.communityFeed).toHaveBeenLastCalledWith(
      "k1", "FOR_YOU", undefined, undefined, 20, undefined, "POLL",
    );
    await act(async () => result.current.setPostType("COMMUNITY_HELP"));
    expect(mockFeedApi.communityFeed).toHaveBeenLastCalledWith(
      "k1", "FOR_YOU", undefined, undefined, 20, undefined, "COMMUNITY_HELP",
    );
    await act(async () => result.current.setPostType(null));
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(mockFeedApi.communityFeed).toHaveBeenLastCalledWith(
      "k1", "FOR_YOU", undefined, undefined, 20, undefined, undefined,
    );
  });

  it("restores a post at its position when the delete fails", async () => {
    mockFeedApi.deletePost.mockRejectedValue(new Error("offline"));
    const { result } = await renderHook(() => useFeed());
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.deletePost("a");
    });
    expect(ok).toBe(false);
    expect(result.current.items.map((i) => i.sourceId)).toEqual(["a", "b"]);
  });

  it("keeps a deleted post removed on success", async () => {
    mockFeedApi.deletePost.mockResolvedValue(undefined);
    const { result } = await renderHook(() => useFeed());
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    await act(async () => {
      await result.current.deletePost("a");
    });
    expect(result.current.items.map((i) => i.sourceId)).toEqual(["b"]);
  });
});

describe("useFeed after the viewer posts", () => {
  it("reloads the current feed so the new post shows without a pull to refresh", async () => {
    const { result } = await renderHook(() => useFeed());
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    await act(async () => result.current.setMode("LATEST"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    mockFeedApi.communityFeed.mockClear();
    let respond: (page: unknown) => void = () => {};
    mockFeedApi.communityFeed.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));

    await act(async () => publishPostCreated(mockApiClient as never, "GENERAL"));
    // Same mode and filters, and the posts already on screen stay there meanwhile.
    expect(mockFeedApi.communityFeed).toHaveBeenCalledTimes(1);
    expect(mockFeedApi.communityFeed.mock.calls[0].slice(0, 2)).toEqual(["k1", "LATEST"]);
    expect(result.current.items.map((i) => i.sourceId)).toEqual(["a", "b"]);

    await act(async () => respond({ items: [item("new"), item("a"), item("b")], nextCursor: null }));
    expect(result.current.items.map((i) => i.sourceId)).toEqual(["new", "a", "b"]);
  });

  it("does not reload for a reel, which this feed never lists", async () => {
    const { result } = await renderHook(() => useFeed());
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    mockFeedApi.communityFeed.mockClear();
    await act(async () => publishPostCreated(mockApiClient as never, "REEL"));
    expect(mockFeedApi.communityFeed).not.toHaveBeenCalled();
  });

  it("peeks at posts newer than the list without changing it", async () => {
    const at = (min: number) => new Date(Date.UTC(2026, 11, 30, 12, min)).toISOString();
    const post = (id: string, min: number, author = "u1") => ({
      ...item(id),
      publishedAt: at(min),
      author: { id: author },
    });
    mockFeedApi.communityFeed.mockResolvedValueOnce({
      items: [post("a", 10), post("b", 5)],
      nextCursor: null,
    });
    const { result } = await renderHook(() => useFeed());
    await waitFor(() => expect(result.current.items).toHaveLength(2));

    // Two newer posts, one of them the viewer's own (already shown when posted).
    mockFeedApi.communityFeed.mockResolvedValueOnce({
      items: [post("new1", 20), post("mine", 15, "me"), post("a", 10), post("b", 5)],
      nextCursor: null,
    });
    let newer: { sourceId: string }[] = [];
    await act(async () => {
      newer = await result.current.peekNewer();
    });
    expect(newer.map((i) => i.sourceId)).toEqual(["new1"]);
    expect(result.current.items.map((i) => i.sourceId)).toEqual(["a", "b"]);

    mockFeedApi.communityFeed.mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      newer = await result.current.peekNewer();
    });
    expect(newer).toEqual([]);
  });
});
