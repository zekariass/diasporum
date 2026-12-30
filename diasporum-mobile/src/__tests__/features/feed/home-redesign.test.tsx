/**
 * Home — header buttons, the origin-country clock, the
 * "Happening now" strip and the merged scope + category chip row.
 */
import React from "react";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react-native";

import { FeedFilterChips } from "@/features/feed/components/feed-controls";
import { FeedHeader } from "@/features/feed/components/feed-header";
import { HappeningNow, happeningMeta, happeningWhen } from "@/features/feed/components/happening-now";
import { useHappeningNow } from "@/features/feed/hooks/use-happening-now";
import type { EventItem } from "@/features/events/types/event-types";
import type { CategoryView } from "@/features/feed/types/feed-types";

const mockPush = jest.fn();
const mockOpenCommunity = jest.fn();
const mockDiscover = jest.fn();
const mockApiClient = {};
let mockUnread = 0;
let mockViewingAll = false;
let mockCommunityName: string | null = "Ethiopians in United Kingdom";
let mockSession: Record<string, unknown> = {};

const COUNTRIES: Record<string, { id: string; name: string; iso2: string; flagEmoji: string }> = {
  et: { id: "et", name: "Ethiopia", iso2: "ET", flagEmoji: "\u{1F1EA}\u{1F1F9}" },
  gb: { id: "gb", name: "United Kingdom", iso2: "GB", flagEmoji: "\u{1F1EC}\u{1F1E7}" },
};

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@/core/navigation/drawer-context", () => ({
  useNavigationDrawers: () => ({ openCommunity: mockOpenCommunity }),
}));
jest.mock("@/features/notifications/hooks/use-activity", () => ({
  useActivity: () => ({ notificationsUnread: mockUnread }),
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockApiClient, session: mockSession }),
}));
jest.mock("@/features/feed/hooks/use-active-community-name", () => ({
  useActiveCommunityName: () => mockCommunityName,
}));
jest.mock("@/features/feed/hooks/use-viewing-all", () => ({
  useViewingAll: () => mockViewingAll,
}));
jest.mock("@/features/feed/hooks/use-home-country", () => ({
  useCountry: (id: string | null) => (id ? (COUNTRIES[id] ?? null) : null),
  useHomeCountry: () => COUNTRIES.et,
}));
jest.mock("@/features/communities/components/community-avatar", () => ({
  CommunityAvatar: () => null,
}));
jest.mock("@/features/events/services/event-api", () => ({
  createEventApi: () => ({ discover: mockDiscover }),
}));

function session(overrides: Record<string, unknown> = {}) {
  return {
    activeCommunityId: "community-1",
    profile: { originCountryId: "et", currentCountryId: "gb" },
    access: {
      defaultCommunityId: "community-1",
      activeCommunityId: "community-1",
      communities: [
        {
          communityId: "community-1",
          communityName: "Ethiopians in United Kingdom",
          accessType: "DEFAULT",
          originCountryId: "et",
          destinationCountryId: "gb",
          modules: { EVENTS: true },
        },
      ],
    },
    ...overrides,
  };
}

function makeEvent(id: string, overrides: Partial<EventItem["event"]> = {}, attending = 0): EventItem {
  return {
    event: {
      id,
      title: `Event ${id}`,
      startsAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
      endsAt: null,
      timezone: "Europe/London",
      locationName: "Camden",
      eventMode: "IN_PERSON",
      cancelledAt: null,
      ...overrides,
    } as EventItem["event"],
    category: null,
    counts: { going: attending, interested: 0, waitlisted: 0, attending },
    myRsvp: null,
    saved: false,
    canManage: false,
    soldOut: false,
  };
}

const CATEGORIES = [
  { id: "cat-general", name: "General", categoryCode: "GENERAL" },
  { id: "cat-questions", name: "Questions", categoryCode: "QUESTIONS" },
  { id: "cat-help", name: "Help", categoryCode: "HELP" },
] as CategoryView[];

beforeEach(() => {
  jest.clearAllMocks();
  mockUnread = 0;
  mockViewingAll = false;
  mockCommunityName = "Ethiopians in United Kingdom";
  mockSession = session();
});

describe("FeedHeader", () => {
  it("shows the community, opens the switcher, search and notifications", async () => {
    await render(<FeedHeader />);
    expect(screen.getByText("Ethiopians in United Kingdom")).toBeTruthy();
    expect(screen.getByText("\u{1F1EA}\u{1F1F9}")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Switch community"));
    expect(mockOpenCommunity).toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText("Search"));
    expect(mockPush).toHaveBeenCalledWith("/(app)/(tabs)/explore");

    await fireEvent.press(screen.getByLabelText("Notifications"));
    expect(mockPush).toHaveBeenCalledWith("/(app)/notifications");
  });

  it("announces unread notifications", async () => {
    mockUnread = 3;
    await render(<FeedHeader />);
    expect(screen.getByLabelText("Notifications, 3 unread")).toBeTruthy();
  });

  it("names the merged view when viewing every community", async () => {
    mockViewingAll = true;
    await render(<FeedHeader />);
    expect(screen.getByText("All my communities")).toBeTruthy();
  });
});

describe("FeedHeader clock", () => {
  it("shows the origin country's time and reads it out", async () => {
    await render(<FeedHeader />);
    expect(screen.getByText(/^Ethiopia \d{1,2}:\d{2}$/)).toBeTruthy();
    expect(screen.getByLabelText("Switch community").props.accessibilityValue.text).toMatch(
      /^Ethiopians in United Kingdom\. Time in Ethiopia: \d{1,2}:\d{2}$/,
    );
  });

  it("leaves the clock out when the viewer lives in their origin country", async () => {
    mockSession = session({ profile: { originCountryId: "et", currentCountryId: "et" } });
    await render(<FeedHeader />);
    expect(screen.queryByTestId("home-clock")).toBeNull();
  });
});

describe("HappeningNow", () => {
  it("renders nothing without events", async () => {
    await render(<HappeningNow items={[]} onOpen={jest.fn()} onSeeAll={jest.fn()} />);
    expect(screen.queryByText("Happening now")).toBeNull();
  });

  it("lists events, opens one and sees all", async () => {
    const onOpen = jest.fn();
    const onSeeAll = jest.fn();
    await render(
      <HappeningNow items={[makeEvent("e1", {}, 84), makeEvent("e2")]} onOpen={onOpen} onSeeAll={onSeeAll} />,
    );
    expect(screen.getByText("Happening now")).toBeTruthy();
    expect(screen.getByText("Event e1")).toBeTruthy();
    expect(screen.getByLabelText(/^Event e1, .*Camden · 84 attending$/)).toBeTruthy();
    expect(screen.getAllByText(/ · Camden$/)).toHaveLength(2);

    await fireEvent.press(screen.getByLabelText(/^Event e2, /));
    expect(onOpen).toHaveBeenCalledWith("e2");
    await fireEvent.press(screen.getByLabelText("See all"));
    expect(onSeeAll).toHaveBeenCalled();
  });

  it("labels today, tonight, tomorrow and later dates in the event's zone", () => {
    const now = Date.parse("2026-12-24T09:00:00Z");
    expect(happeningWhen("2026-12-24T12:30:00Z", "UTC", now)).toBe("Today · 12:30");
    expect(happeningWhen("2026-12-24T19:00:00Z", "UTC", now)).toBe("Tonight · 19:00");
    expect(happeningWhen("2026-12-25T18:00:00Z", "UTC", now)).toBe("Tomorrow · 18:00");
    expect(happeningWhen("2026-12-28T18:00:00Z", "UTC", now)).toBe("Mon 28 Dec · 18:00");
    expect(happeningWhen("2026-12-24T08:00:00Z", "UTC", now)).toBe("On now");
  });

  it("falls back to Online and leaves out an empty head count", () => {
    expect(happeningMeta(makeEvent("e3", { locationName: null, eventMode: "ONLINE_EXTERNAL" }))).toBe("Online");
  });
});

describe("useHappeningNow", () => {
  it("loads the active community's upcoming events, without cancelled or past ones", async () => {
    mockDiscover.mockResolvedValue({
      items: [
        makeEvent("live"),
        makeEvent("cancelled", { cancelledAt: "2026-12-01T00:00:00Z" }),
        makeEvent("past", { startsAt: "2020-01-01T00:00:00Z" }),
      ],
      nextCursor: null,
    });
    const { result } = await renderHook(() => useHappeningNow({ viewingAll: false }));
    await waitFor(() => expect(result.current?.map((i) => i.event.id)).toEqual(["live"]));
    expect(mockDiscover).toHaveBeenCalledWith({ communityId: "community-1" }, undefined, 6);
  });

  it("shows three events and is null until they load", async () => {
    mockDiscover.mockResolvedValue({ items: ["a", "b", "c", "d"].map((id) => makeEvent(id)), nextCursor: null });
    const seen: unknown[] = [];
    const { result } = await renderHook(() => {
      const items = useHappeningNow({ viewingAll: false });
      seen.push(items);
      return items;
    });
    await waitFor(() => expect(result.current?.map((i) => i.event.id)).toEqual(["a", "b", "c"]));
    expect(seen[0]).toBeNull();
  });

  it("spans every community in the merged view", async () => {
    mockDiscover.mockResolvedValue({ items: [makeEvent("any")], nextCursor: null });
    const { result } = await renderHook(() => useHappeningNow({ viewingAll: true }));
    await waitFor(() => expect(result.current).toHaveLength(1));
    expect(mockDiscover).toHaveBeenCalledWith({}, undefined, 6);
  });

  it("stays empty when events are off for the community or the fetch fails", async () => {
    const off = session();
    (off.access.communities[0].modules as Record<string, boolean>).EVENTS = false;
    mockSession = off;
    const disabled = await renderHook(() => useHappeningNow({ viewingAll: false }));
    expect(disabled.result.current).toEqual([]);
    expect(mockDiscover).not.toHaveBeenCalled();

    mockSession = session();
    mockDiscover.mockRejectedValue(new Error("offline"));
    const failed = await renderHook(() => useHappeningNow({ viewingAll: false }));
    await waitFor(() => expect(failed.result.current).toEqual([]));
    expect(mockDiscover).toHaveBeenCalled();
  });
});

describe("FeedFilterChips", () => {
  function mount(props: Partial<React.ComponentProps<typeof FeedFilterChips>> = {}) {
    const onModeChange = jest.fn();
    const onCategoryChange = jest.fn();
    return {
      onModeChange,
      onCategoryChange,
      view: render(
        <FeedFilterChips
          mode="FOR_YOU"
          onModeChange={onModeChange}
          categories={CATEGORIES}
          selectedCategoryId={null}
          onCategoryChange={onCategoryChange}
          {...props}
        />,
      ),
    };
  }

  it("puts the scopes and the categories (but not General) in one row", async () => {
    const { view } = mount();
    await view;
    expect(screen.getByLabelText("For you feed").props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByLabelText("Following feed")).toBeTruthy();
    expect(screen.getByLabelText("Latest feed")).toBeTruthy();
    expect(screen.getByLabelText("Questions")).toBeTruthy();
    expect(screen.getByLabelText("Help")).toBeTruthy();
    expect(screen.queryByLabelText("General")).toBeNull();
  });

  it("switches the scope and toggles a category independently", async () => {
    const { view, onModeChange, onCategoryChange } = mount();
    await view;
    await fireEvent.press(screen.getByLabelText("Following feed"));
    expect(onModeChange).toHaveBeenCalledWith("FOLLOWING");
    await fireEvent.press(screen.getByLabelText("Questions"));
    expect(onCategoryChange).toHaveBeenCalledWith("cat-questions");
  });

  it("clears the category when the selected chip is tapped again", async () => {
    const { view, onCategoryChange } = mount({ selectedCategoryId: "cat-help" });
    await view;
    expect(screen.getByLabelText("Help").props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByLabelText("Help"));
    expect(onCategoryChange).toHaveBeenCalledWith(null);
  });

  it("hides the categories in the merged view", async () => {
    const { view } = mount({ showCategories: false });
    await view;
    expect(screen.getByLabelText("For you feed")).toBeTruthy();
    expect(screen.queryByLabelText("Questions")).toBeNull();
  });
});
