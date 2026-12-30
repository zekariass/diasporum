/** Home timeline events: placement, the Interested toggle and hidden repeats. */
import { act, renderHook } from "@testing-library/react-native";

import { useEventInterest } from "@/features/feed/hooks/use-event-interest";
import type { FeedItem } from "@/features/feed/types/feed-types";
import { arrangeEvents } from "@/features/feed/utils/feed-events";

const mockSetRsvp = jest.fn();
const mockRemoveRsvp = jest.fn();
const mockEventDetail = jest.fn();
const mockAlert = jest.fn();
const mockApiClient = {};

jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockApiClient }),
}));
jest.mock("@/features/events/services/event-api", () => ({
  createEventApi: () => ({
    setRsvp: mockSetRsvp,
    removeRsvp: mockRemoveRsvp,
    eventDetail: mockEventDetail,
  }),
}));
jest.mock("@/shared/components/alert-host", () => ({
  appAlert: (...args: unknown[]) => mockAlert(...args),
}));

const feed = (...ids: string[]) =>
  ids.map(
    (id) =>
      ({
        itemId: id,
        sourceId: id,
        contentType: id.startsWith("e") ? "EVENT_REFERENCE" : "GENERAL",
        payload: {},
      }) as unknown as FeedItem,
  );
const ids = (items: FeedItem[]) => items.map((i) => i.sourceId);
const NOTHING_ABOVE = new Set<string>();

describe("arrangeEvents", () => {
  it("drops events the strip already shows", () => {
    const out = arrangeEvents(feed("p1", "e1", "e2", "p2"), {
      shownAbove: new Set(["e1"]),
      spaced: false,
      hasMore: false,
    });
    expect(ids(out)).toEqual(["p1", "e2", "p2"]);
  });

  it("holds every event back until the strip has loaded", () => {
    const out = arrangeEvents(feed("e1", "p1"), { shownAbove: null, spaced: true, hasMore: false });
    expect(ids(out)).toEqual(["p1"]);
  });

  it("puts two posts before each event", () => {
    const out = arrangeEvents(feed("e1", "e2", "p1", "p2", "p3", "p4", "p5"), {
      shownAbove: NOTHING_ABOVE,
      spaced: true,
      hasMore: false,
    });
    expect(ids(out)).toEqual(["p1", "p2", "e1", "p3", "p4", "e2", "p5"]);
  });

  it("never moves rows already shown when the next page arrives", () => {
    const options = { shownAbove: NOTHING_ABOVE, spaced: true, hasMore: true };
    const first = ids(arrangeEvents(feed("p1", "e1", "e2", "p2", "p3"), options));
    expect(first).toEqual(["p1", "p2", "e1", "p3"]);
    const both = ids(arrangeEvents(feed("p1", "e1", "e2", "p2", "p3", "p4"), options));
    expect(both.slice(0, first.length)).toEqual(first);
    expect(both).toContain("e2");
  });

  it("keeps the leftover events once there are no more posts", () => {
    const out = arrangeEvents(feed("e1", "e2", "p1"), {
      shownAbove: NOTHING_ABOVE,
      spaced: true,
      hasMore: false,
    });
    expect(ids(out)).toEqual(["p1", "e1", "e2"]);
  });
});

describe("useEventInterest", () => {
  const item = (myRsvp: string | null = null) =>
    ({
      sourceId: "e1",
      payload: { myRsvp, event: { title: "Gala", rsvpCount: 2, attendingCount: 2, interestedCount: 1 } },
    }) as unknown as FeedItem;
  const counts = (interested: number) => ({ going: 2, attending: 2, waitlisted: 0, interested });

  beforeEach(() => jest.clearAllMocks());

  it("updates at once, ignores a second tap and settles on the server's counts", async () => {
    let finish!: (v: unknown) => void;
    mockSetRsvp.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const update = jest.fn();
    const { result } = await renderHook(() => useEventInterest(update));
    let first!: Promise<void>;
    await act(async () => {
      first = result.current.toggleInterested(item());
      await result.current.toggleInterested(item());
    });
    expect(mockSetRsvp).toHaveBeenCalledTimes(1);
    expect(mockSetRsvp).toHaveBeenCalledWith("e1", "INTERESTED");
    expect(update).toHaveBeenLastCalledWith("e1", {
      payload: expect.objectContaining({
        myRsvp: "INTERESTED",
        event: expect.objectContaining({ interestedCount: 2 }),
      }),
    });
    await act(async () => {
      finish({ status: "INTERESTED", counts: counts(5) });
      await first;
    });
    expect(update.mock.lastCall[1].payload.event.interestedCount).toBe(5);
  });

  it("removes the response when it was already Interested", async () => {
    mockRemoveRsvp.mockResolvedValue({ status: null, counts: counts(0) });
    const update = jest.fn();
    const { result } = await renderHook(() => useEventInterest(update));
    await act(() => result.current.toggleInterested(item("INTERESTED")));
    expect(mockRemoveRsvp).toHaveBeenCalledWith("e1");
    expect(update.mock.lastCall[1].payload).toMatchObject({ myRsvp: null, event: { interestedCount: 0 } });
  });

  it("puts the row back and says so when saving fails", async () => {
    mockSetRsvp.mockRejectedValue(new Error("offline"));
    const update = jest.fn();
    const before = item();
    const { result } = await renderHook(() => useEventInterest(update));
    await act(() => result.current.toggleInterested(before));
    expect(update).toHaveBeenLastCalledWith("e1", { payload: before.payload });
    expect(mockAlert).toHaveBeenCalledTimes(1);
  });

  it("picks up a response made on the event's screen", async () => {
    mockEventDetail.mockResolvedValue({ myRsvp: "GOING", counts: { ...counts(1), going: 3, attending: 3 } });
    const update = jest.fn();
    const { result } = await renderHook(() => useEventInterest(update));
    await act(() => result.current.refreshEvent(item()));
    expect(update.mock.lastCall[1].payload).toMatchObject({ myRsvp: "GOING", event: { attendingCount: 3 } });
  });
});
