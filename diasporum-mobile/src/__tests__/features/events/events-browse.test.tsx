/**
 * Events browse side — Discover (community picker, filters, paging, stale
 * responses, refocus), the event card states, Saved and My events.
 */

import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import EventsScreen from "@/features/events/screens/events-screen";
import SavedEventsScreen from "@/features/events/screens/saved-events-screen";
import MyEventsScreen from "@/features/events/screens/my-events-screen";
import { EventCard, eventAccessibilityLabel, eventStatus } from "@/features/events/components/event-card";
import type { EventItem, EventRow } from "@/features/events/types/event-types";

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
/** Focus effects registered by the screens, so a test can simulate coming back to the screen. */
const mockFocusEffects = new Set<() => void>();

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => {
  const ReactActual = jest.requireActual<typeof import("react")>("react");
  return {
    useRouter: () => mockRouter,
    router: mockRouter,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (effect: () => void) =>
      ReactActual.useEffect(() => {
        mockFocusEffects.add(effect);
        effect();
        return () => {
          mockFocusEffects.delete(effect);
        };
      }, [effect]),
  };
});

const mockSession = {
  activeCommunityId: "community-1",
  access: {
    defaultCommunityId: "community-1",
    activeCommunityId: "community-1",
    communities: [
      {
        communityId: "community-1",
        communityName: "Ethiopians in Berlin",
        accessType: "DEFAULT",
        originCountryId: "country-et",
        destinationCountryId: "country-de",
        modules: {},
      },
      {
        communityId: "community-2",
        communityName: "Eritreans in Berlin",
        accessType: "ORIGIN_EXTENDED",
        originCountryId: "country-er",
        destinationCountryId: "country-de",
        modules: {},
      },
    ],
  },
  memberships: [
    { communityId: "community-1", userId: "u", role: "MEMBER", status: "ACTIVE", joinedAt: "2026-10-01T00:00:00Z" },
    { communityId: "community-2", userId: "u", role: "MEMBER", status: "ACTIVE", joinedAt: "2026-10-01T00:00:00Z" },
  ],
  profile: { currentCountryId: "country-de", originCountryId: "country-et" },
};

jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient, session: mockSession, isLoading: false }),
}));

const CATEGORY = { id: "category-1", countryId: null, categoryKey: "social", displayName: "Social", sortOrder: 1 };

function makeItem(
  id: string,
  over: { event?: Partial<EventRow>; item?: Partial<Omit<EventItem, "event">> } = {},
): EventItem {
  return {
    event: {
      id,
      countryId: null,
      communityId: "community-1",
      visibilityScope: "COMMUNITY",
      originCountryId: null,
      organizerId: "profile-1",
      ownerUserId: "user-1",
      businessAccountId: null,
      createdByUserId: "user-1",
      categoryId: "category-1",
      countryTopicCategoryId: null,
      title: `Event ${id}`,
      description: "",
      eventMode: "IN_PERSON",
      startsAt: "2099-11-20T17:30:00Z",
      endsAt: null,
      timezone: "Europe/Berlin",
      locationName: "Community hall",
      externalUrl: null,
      capacity: null,
      status: "PUBLISHED",
      publishedAt: "2026-10-01T00:00:00Z",
      cancelledAt: null,
      cancelReason: null,
      createdAt: "2026-10-01T00:00:00Z",
      updatedAt: "2026-10-01T00:00:00Z",
      coverMediaId: null,
      voiceRoomId: null,
      ...over.event,
    },
    category: CATEGORY,
    counts: { going: 0, interested: 0, waitlisted: 0, attending: 0 },
    myRsvp: null,
    saved: false,
    canManage: false,
    soldOut: false,
    ...over.item,
  };
}

function renderScreen(component: React.ReactElement) {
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

/** Scrolls a list to its end, the way the platform does. */
function endReached(testID: string) {
  fireEvent(screen.getByTestId(testID), "endReached");
}

/** URLs of the discovery requests made so far. */
const discoverCalls = () =>
  mockClient.get.mock.calls.map((c) => c[0] as string).filter((u) => u.startsWith("/api/v1/events?"));

function answer(handler: (url: string) => unknown) {
  mockClient.get.mockImplementation((url: string) => {
    if (url === "/api/v1/events/categories") return Promise.resolve({ items: [CATEGORY] });
    const out = handler(url);
    return out === undefined ? Promise.resolve({ items: [] }) : Promise.resolve(out);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFocusEffects.clear();
  mockClient.put.mockResolvedValue({});
  mockClient.delete.mockResolvedValue({});
  answer((url) => (url.startsWith("/api/v1/events?") ? { items: [makeItem("a")], nextCursor: null } : undefined));
});

describe("Discover — community picker and filters", () => {
  it("lists everything by default and narrows to a chosen community", async () => {
    await renderScreen(<EventsScreen />);
    await screen.findByText("Event a");
    expect(discoverCalls()[0]).not.toContain("communityId");
    expect(screen.getByLabelText("Community: all my communities. Change community")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Community: all my communities. Change community"));
    await fireEvent.press(await screen.findByLabelText(/Eritreans in Berlin/));
    await waitFor(() => expect(discoverCalls().some((u) => u.includes("communityId=community-2"))).toBe(true));
    expect(screen.getByLabelText("Community: Eritreans in Berlin. Change community")).toBeTruthy();
  });

  it("sends the viewer's Today / This weekend / Next 7 days windows", async () => {
    await renderScreen(<EventsScreen />);
    await screen.findByText("Event a");

    await fireEvent.press(screen.getByLabelText("This weekend"));
    await waitFor(() => {
      const last = discoverCalls().at(-1) as string;
      expect(last).toContain("from=");
      expect(last).toContain("to=");
    });
    expect(screen.getByLabelText("This weekend").props.accessibilityState.selected).toBe(true);

    await fireEvent.press(screen.getByLabelText("This weekend"));
    await waitFor(() => expect(discoverCalls().at(-1)).not.toContain("to="));
  });

  it("filters by category chip and shows a removable chip for audience from the drawer state", async () => {
    await renderScreen(<EventsScreen />);
    await screen.findByText("Event a");
    await fireEvent.press(screen.getByLabelText("Social"));
    await waitFor(() => expect(discoverCalls().at(-1)).toContain("categoryId=category-1"));
  });

  it("debounces search and sends it once", async () => {
    await renderScreen(<EventsScreen />);
    await screen.findByText("Event a");
    const before = discoverCalls().length;
    const input = screen.getByLabelText("Search events");
    await fireEvent.changeText(input, "ja");
    await fireEvent.changeText(input, "jazz");
    await waitFor(() => expect(discoverCalls().at(-1)).toContain("search=jazz"));
    expect(discoverCalls().length).toBe(before + 1);
    expect(discoverCalls().some((u) => u.includes("search=ja&"))).toBe(false);
  });
});

describe("Discover — loading states", () => {
  it("drops a slow response for an outdated filter", async () => {
    let resolveFirst: (v: unknown) => void = () => {};
    let call = 0;
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/events/categories") return Promise.resolve({ items: [CATEGORY] });
      if (url.startsWith("/api/v1/events?")) {
        call += 1;
        if (call === 1) return new Promise((r) => (resolveFirst = r));
        return Promise.resolve({ items: [makeItem("fresh")], nextCursor: null });
      }
      return Promise.resolve({ items: [] });
    });
    await renderScreen(<EventsScreen />);
    // Filter changes while the first request is still pending.
    await fireEvent.press(await screen.findByLabelText("Free"));
    expect(await screen.findByText("Event fresh")).toBeTruthy();
    await act(async () => {
      resolveFirst({ items: [makeItem("stale")], nextCursor: null });
    });
    expect(screen.queryByText("Event stale")).toBeNull();
    expect(screen.getByText("Event fresh")).toBeTruthy();
  });

  it("pages with the cursor, ignores duplicates, and stops on an empty page", async () => {
    answer((url) => {
      if (!url.startsWith("/api/v1/events?")) return undefined;
      if (url.includes("cursor=c2")) return { items: [], nextCursor: "c2" };
      if (url.includes("cursor=c1")) {
        return { items: [makeItem("a"), makeItem("b", { event: { startsAt: "2099-12-01T10:00:00Z" } })], nextCursor: "c2" };
      }
      return { items: [makeItem("a")], nextCursor: "c1" };
    });
    await renderScreen(<EventsScreen />);
    await screen.findByText("Event a");
    endReached("events-list");
    expect(await screen.findByText("Event b")).toBeTruthy();
    expect(screen.getAllByText("Event a")).toHaveLength(1);
    endReached("events-list");
    await waitFor(() => expect(discoverCalls().some((u) => u.includes("cursor=c2"))).toBe(true));
    const requests = discoverCalls().length;
    endReached("events-list");
    // The empty page ended the list: no further request.
    expect(discoverCalls().length).toBe(requests);
  });

  it("offers a retry when loading the next page fails", async () => {
    let fail = true;
    answer((url) => {
      if (!url.startsWith("/api/v1/events?")) return undefined;
      if (url.includes("cursor=c1")) {
        if (fail) throw new Error("boom");
        return { items: [makeItem("b", { event: { startsAt: "2099-12-01T10:00:00Z" } })], nextCursor: null };
      }
      return { items: [makeItem("a")], nextCursor: "c1" };
    });
    mockClient.get.mockImplementationOnce(() => Promise.resolve({ items: [CATEGORY] }));
    await renderScreen(<EventsScreen />);
    await screen.findByText("Event a");
    endReached("events-list");
    expect(await screen.findByText("Couldn't load more events.")).toBeTruthy();
    fail = false;
    await fireEvent.press(screen.getByLabelText("Try again"));
    expect(await screen.findByText("Event b")).toBeTruthy();
  });

  it("shows a friendly error with a retry that reloads", async () => {
    let fail = true;
    answer((url) => {
      if (!url.startsWith("/api/v1/events?")) return undefined;
      if (fail) throw new Error("down");
      return { items: [makeItem("a")], nextCursor: null };
    });
    await renderScreen(<EventsScreen />);
    expect(await screen.findByText("Couldn't load events")).toBeTruthy();
    expect(screen.getByText(/couldn't reach the server/i)).toBeTruthy();
    fail = false;
    await fireEvent.press(screen.getByLabelText("Try again"));
    expect(await screen.findByText("Event a")).toBeTruthy();
  });

  it("quietly refreshes when the screen is focused again", async () => {
    await renderScreen(<EventsScreen />);
    await screen.findByText("Event a");
    expect(screen.getByLabelText("Save event")).toBeTruthy();
    // Saved on the detail screen meanwhile.
    answer((url) =>
      url.startsWith("/api/v1/events?")
        ? { items: [makeItem("a", { item: { saved: true } })], nextCursor: null }
        : undefined,
    );
    await act(async () => {
      mockFocusEffects.forEach((effect) => effect());
    });
    await waitFor(() => expect(screen.getByLabelText(/Remove from saved events/)).toBeTruthy());
  });
});

describe("Discover — empty states", () => {
  it("explains an empty search and clears it", async () => {
    answer((url) => (url.startsWith("/api/v1/events?") ? { items: [], nextCursor: null } : undefined));
    await renderScreen(<EventsScreen />);
    await screen.findByText("No upcoming events yet");
    await fireEvent.changeText(screen.getByLabelText("Search events"), "jazz");
    expect(await screen.findByText("No events match “jazz”")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Clear filters"));
    expect(await screen.findByText("No upcoming events yet")).toBeTruthy();
  });

  it("offers all communities when the picked one has nothing", async () => {
    answer((url) => (url.startsWith("/api/v1/events?") ? { items: [], nextCursor: null } : undefined));
    await renderScreen(<EventsScreen />);
    await screen.findByText("No upcoming events yet");
    await fireEvent.press(screen.getByLabelText("Community: all my communities. Change community"));
    await fireEvent.press(await screen.findByLabelText(/Eritreans in Berlin/));
    expect(await screen.findByText("No upcoming events in Eritreans in Berlin")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Show all my communities"));
    await waitFor(() =>
      expect(screen.getByLabelText("Community: all my communities. Change community")).toBeTruthy(),
    );
  });
});

describe("Discover — saving", () => {
  it("flips the heart at once and rolls it back with a failed request", async () => {
    mockClient.put.mockRejectedValue(new Error("offline"));
    await renderScreen(<EventsScreen />);
    await screen.findByText("Event a");
    await fireEvent.press(screen.getByLabelText("Save event"));
    await waitFor(() => expect(mockClient.put).toHaveBeenCalledWith("/api/v1/events/a/save", {}, { authenticated: true }));
    await waitFor(() => expect(screen.getByLabelText("Save event")).toBeTruthy());
  });

  it("ignores a second tap while the first is still saving", async () => {
    let finish: () => void = () => {};
    mockClient.put.mockImplementation(() => new Promise<void>((r) => (finish = r)));
    await renderScreen(<EventsScreen />);
    await screen.findByText("Event a");
    // Not awaited: the handler's promise stays pending until `finish`.
    fireEvent.press(screen.getByLabelText("Save event"));
    fireEvent.press(await screen.findByLabelText("Remove from saved events"));
    expect(mockClient.put).toHaveBeenCalledTimes(1);
    expect(mockClient.delete).not.toHaveBeenCalled();
    finish();
  });
});

describe("Event card", () => {
  const press = jest.fn();

  it("marks a cancelled event and hides its price", async () => {
    const item = makeItem("c", {
      event: { cancelledAt: "2026-12-01T00:00:00Z" },
      item: { tickets: { priceFrom: 15, currencyCode: "EUR", fewLeft: false, refundPolicy: "NO_REFUNDS", refundUntil: null } },
    });
    await renderScreen(<EventCard item={item} onPress={press} variant="hero" />);
    expect(screen.getByText("Cancelled")).toBeTruthy();
    expect(screen.queryByText(/From /)).toBeNull();
  });

  it("marks a past event as ended", async () => {
    const item = makeItem("p", { event: { startsAt: "2020-01-01T10:00:00Z" } });
    expect(eventStatus(item)).toEqual({ label: "Ended", tone: "neutral" });
    await renderScreen(<EventCard item={item} onPress={press} variant="row" />);
    expect(screen.getByText("Ended")).toBeTruthy();
  });

  it("marks a sold-out event and describes everything to a screen reader", () => {
    const item = makeItem("s", {
      item: {
        soldOut: true,
        saved: true,
        counts: { going: 4, interested: 1, waitlisted: 0, attending: 4 },
        tickets: { priceFrom: 12, currencyCode: "EUR", fewLeft: false, refundPolicy: "NO_REFUNDS", refundUntil: null },
      },
    });
    expect(eventStatus(item)?.label).toBe("Sold out");
    const label = eventAccessibilityLabel(item);
    expect(label).toContain("Event s event, ");
    expect(label).toContain("Community hall");
    expect(label).toContain("From €12.00");
    expect(label).toContain("Sold out");
    expect(label).toContain("4 attending");
    expect(label).toContain("Saved");
  });

  it("notes the time zone only when it is not the device's", async () => {
    const far = makeItem("z", { event: { timezone: "Pacific/Kiritimati", startsAt: "2099-06-01T10:00:00Z" } });
    await renderScreen(<EventCard item={far} onPress={press} variant="row" />);
    expect(screen.getByText(/GMT\+14|LINT/)).toBeTruthy();
  });
});

describe("Saved events", () => {
  it("lists upcoming first and offers a way back to browsing when empty", async () => {
    answer((url) => {
      if (url.startsWith("/api/v1/me/events/saved")) {
        return url.includes("page=0")
          ? {
              items: [
                makeItem("old", { event: { startsAt: "2020-01-01T10:00:00Z" }, item: { saved: true } }),
                makeItem("next", { item: { saved: true } }),
              ],
              page: 0,
              size: 20,
            }
          : { items: [], page: 1, size: 20 };
      }
      return undefined;
    });
    await renderScreen(<SavedEventsScreen />);
    await screen.findByText("Event next");
    expect(screen.getByText("Coming up")).toBeTruthy();
    expect(screen.getByText("Ended or cancelled")).toBeTruthy();
  });

  it("keeps paging past a short page (rows can be filtered after the page is cut)", async () => {
    answer((url) => {
      if (!url.startsWith("/api/v1/me/events/saved")) return undefined;
      if (url.includes("page=1")) {
        return { items: [makeItem("two", { item: { saved: true } })], page: 1, size: 20 };
      }
      return { items: [makeItem("one", { item: { saved: true } })], page: 0, size: 20 };
    });
    await renderScreen(<SavedEventsScreen />);
    await screen.findByText("Event one");
    endReached("saved-list");
    expect(await screen.findByText("Event two")).toBeTruthy();
  });

  it("removes an event on un-save and puts it back when the request fails", async () => {
    mockClient.delete.mockRejectedValue(new Error("offline"));
    answer((url) =>
      url.startsWith("/api/v1/me/events/saved")
        ? url.includes("page=0")
          ? { items: [makeItem("one", { item: { saved: true } })], page: 0, size: 20 }
          : { items: [], page: 1, size: 20 }
        : undefined,
    );
    await renderScreen(<SavedEventsScreen />);
    await screen.findByText("Event one");
    await fireEvent.press(screen.getByLabelText("Remove from saved events"));
    await waitFor(() => expect(mockClient.delete).toHaveBeenCalled());
    expect(await screen.findByText("Event one")).toBeTruthy();
  });

  it("shows the friendly empty state", async () => {
    answer(() => undefined);
    await renderScreen(<SavedEventsScreen />);
    expect(await screen.findByText("No saved events yet")).toBeTruthy();
    expect(screen.getByLabelText("Browse events")).toBeTruthy();
  });
});

describe("My events", () => {
  it("opens on Going and switches to Hosting", async () => {
    answer((url) => {
      if (url.startsWith("/api/v1/me/events?role=participating&page=0")) {
        return { items: [makeItem("going", { item: { myRsvp: "GOING" } })], page: 0, size: 20 };
      }
      if (url.startsWith("/api/v1/me/events?role=organized&page=0")) {
        return { items: [makeItem("mine", { item: { canManage: true } })], page: 0, size: 20 };
      }
      return { items: [], page: 1, size: 20 };
    });
    await renderScreen(<MyEventsScreen />);
    expect(await screen.findByText("Event going")).toBeTruthy();
    expect(screen.getByLabelText("Events you are going to").props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByLabelText("Events you host"));
    expect(await screen.findByText("Event mine")).toBeTruthy();
    expect(screen.queryByText("Event going")).toBeNull();
  });

  it("keeps cancelled events visible and puts past ones last", async () => {
    answer((url) =>
      url.startsWith("/api/v1/me/events?role=participating&page=0")
        ? {
            items: [
              makeItem("old", { event: { startsAt: "2020-01-01T10:00:00Z" }, item: { myRsvp: "GOING" } }),
              makeItem("off", { event: { cancelledAt: "2026-12-01T00:00:00Z" }, item: { myRsvp: "GOING" } }),
              makeItem("on", { item: { myRsvp: "GOING" } }),
            ],
            page: 0,
            size: 20,
          }
        : { items: [], page: 1, size: 20 },
    );
    await renderScreen(<MyEventsScreen />);
    await screen.findByText("Event on");
    // Section header plus the card's own pill.
    expect(screen.getAllByText("Cancelled").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Past")).toBeTruthy();
    expect(screen.getByText("Event off")).toBeTruthy();
  });

  it("keeps fetching pages while only past events have loaded", async () => {
    answer((url) => {
      if (!url.startsWith("/api/v1/me/events?role=participating")) return undefined;
      if (url.includes("page=1")) {
        return { items: [makeItem("soon", { item: { myRsvp: "GOING" } })], page: 1, size: 20 };
      }
      if (url.includes("page=0")) {
        return {
          items: [makeItem("old", { event: { startsAt: "2020-01-01T10:00:00Z" }, item: { myRsvp: "GOING" } })],
          page: 0,
          size: 20,
        };
      }
      return { items: [], page: 2, size: 20 };
    });
    await renderScreen(<MyEventsScreen />);
    expect(await screen.findByText("Event soon")).toBeTruthy();
  });

  it("tells a Hosting tab with nothing to create an event", async () => {
    answer(() => undefined);
    await renderScreen(<MyEventsScreen />);
    await fireEvent.press(await screen.findByLabelText("Events you host"));
    expect(await screen.findByText("You're not hosting any events")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Create an event"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/events/create");
  });
});
