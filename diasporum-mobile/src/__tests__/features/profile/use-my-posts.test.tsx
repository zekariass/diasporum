/** useMyPosts: the profile's posts pick up a new post without a pull to refresh. */

import { act, renderHook, waitFor } from "@testing-library/react-native";

import { publishPostCreated } from "@/features/feed/utils/feed-updates";
import { useMyPosts } from "@/features/profile/hooks/use-my-posts";

const mockApiClient = {};
const mockFeedApi = { mine: jest.fn() };

jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockApiClient }),
}));
jest.mock("@/features/feed/services/feed-api", () => ({ createFeedApi: () => mockFeedApi }));

const page = (ids: string[], nextCursor: string | null = null) => ({
  items: ids.map((id) => ({ itemId: `FEED_POST:${id}`, sourceId: id })),
  nextCursor,
  total: ids.length,
});
const created = () => publishPostCreated(mockApiClient as never, "GENERAL");

beforeEach(() => {
  mockFeedApi.mine.mockReset().mockResolvedValue(page(["a"]));
});

describe("useMyPosts after the viewer posts", () => {
  it("reloads the list", async () => {
    const { result } = await renderHook(() => useMyPosts({}, true));
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    mockFeedApi.mine.mockResolvedValue(page(["new", "a"]));
    await act(async () => created());
    expect(result.current.items.map((i) => i.sourceId)).toEqual(["new", "a"]);
  });

  it("reloads after a page that was already loading, instead of dropping the new post", async () => {
    mockFeedApi.mine.mockResolvedValue(page(["a"], "c1"));
    const { result } = await renderHook(() => useMyPosts({}, true));
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    let respond: (value: unknown) => void = () => {};
    mockFeedApi.mine.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));
    await act(async () => result.current.loadMore());
    mockFeedApi.mine.mockResolvedValue(page(["new", "a"], "c1"));
    await act(async () => created());
    expect(mockFeedApi.mine).toHaveBeenCalledTimes(2);
    await act(async () => respond(page(["b"])));
    await waitFor(() => expect(result.current.items.map((i) => i.sourceId)).toEqual(["new", "a"]));
  });

  it("loads nothing for a tab that was never opened", async () => {
    await renderHook(() => useMyPosts({}, false));
    await act(async () => created());
    expect(mockFeedApi.mine).not.toHaveBeenCalled();
  });
});
