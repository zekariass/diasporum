/**
 * Attendee journey on the event detail: the action bar for every state of an
 * event (RSVP, waitlist, sold out, ended, cancelled), the report sheet and the
 * manager's cancel prompt.
 */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import EventDetailScreen from "@/features/events/screens/event-detail-screen";
import type { EventDetail } from "@/features/events/types/event-types";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
let mockParams: Record<string, string> = { id: "event-1" };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => {
  const ReactActual = jest.requireActual<typeof import("react")>("react");
  return {
    useRouter: () => mockRouter,
    get router() {
      return mockRouter;
    },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (effect: () => void) => ReactActual.useEffect(effect, [effect]),
  };
});
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient, session: null, isLoading: false }),
}));

const HOUR = 3600_000;
const iso = (offsetHours: number) => new Date(Date.now() + offsetHours * HOUR).toISOString();

function detail(over: {
  event?: Partial<EventDetail["event"]>;
  item?: Partial<Omit<EventDetail, "event">>;
} = {}): EventDetail {
  return {
    event: {
      id: "event-1",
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
      title: "Coffee night",
      description: "An evening together",
      eventMode: "IN_PERSON",
      startsAt: iso(72),
      endsAt: null,
      timezone: "Europe/Berlin",
      locationName: "Community hall",
      externalUrl: null,
      capacity: 30,
      status: "PUBLISHED",
      publishedAt: iso(-100),
      cancelledAt: null,
      cancelReason: null,
      createdAt: iso(-100),
      updatedAt: iso(-100),
      coverMediaId: null,
      voiceRoomId: null,
      ...over.event,
    },
    category: { id: "category-1", countryId: null, categoryKey: "social", displayName: "Social", sortOrder: 1 },
    counts: { going: 3, interested: 5, waitlisted: 0, attending: 3 },
    myRsvp: null,
    saved: false,
    canManage: false,
    soldOut: false,
    organizer: { id: "profile-1", username: "sara", displayName: "Sara T.", avatarMediaId: null },
    businessAccountName: null,
    ...over.item,
  };
}

const TYPE = {
  id: "type-1",
  eventId: "event-1",
  name: "General admission",
  description: null,
  priceAmount: 25,
  currencyCode: "EUR",
  quantityTotal: 100,
  quantitySold: 10,
  quantityReserved: 0,
  quantityAvailable: 90,
  maxPerOrder: 4,
  salesStartAt: null,
  salesEndAt: null,
  sortOrder: 0,
  active: true,
};

function serve(d: EventDetail, ticketTypes: unknown[] = [], extra: Record<string, unknown> = {}) {
  mockClient.get.mockImplementation((url: string) => {
    if (url in extra) return Promise.resolve(extra[url]);
    if (url === "/api/v1/events/event-1") return Promise.resolve(d);
    if (url === "/api/v1/events/event-1/ticket-types") return Promise.resolve({ items: ticketTypes });
    if (url.startsWith("/api/v1/events/event-1/participants")) {
      return Promise.resolve({ items: [], counts: d.counts, page: 0, size: 6 });
    }
    return Promise.resolve({ items: [] });
  });
}

function renderDetail() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <EventDetailScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { id: "event-1" };
  mockClient.post.mockResolvedValue({});
  mockClient.put.mockResolvedValue({});
});

describe("Event detail action bar", () => {
  it("offers Going and Interested with the spots left", async () => {
    serve(detail());
    await renderDetail();
    expect(await screen.findByLabelText("Going")).toBeTruthy();
    expect(screen.getByLabelText("Interested")).toBeTruthy();
    expect(screen.getAllByText("27 spots left").length).toBeGreaterThan(0);
  });

  it("offers the waitlist when the event is full and tells the guest when they land on it", async () => {
    serve(detail({ item: { counts: { going: 30, interested: 2, waitlisted: 4, attending: 30 } } }));
    mockClient.put.mockResolvedValue({
      status: "WAITLISTED",
      counts: { going: 30, interested: 2, waitlisted: 5, attending: 30 },
      capacity: 30,
      promotedUserId: null,
    });
    await renderDetail();

    await fireEvent.press(await screen.findByLabelText("Join waitlist"));

    await waitFor(() =>
      expect(mockClient.put).toHaveBeenCalledWith(
        "/api/v1/events/event-1/rsvp",
        { status: "GOING" },
        { authenticated: true },
      ),
    );
    expect(await screen.findByText("This event is full. We'll move you in if a spot opens up.")).toBeTruthy();
  });

  it("lets a waitlisted guest leave the waitlist", async () => {
    serve(detail({ item: { myRsvp: "WAITLISTED", counts: { going: 30, interested: 0, waitlisted: 1, attending: 30 } } }));
    mockClient.delete.mockResolvedValue({ status: null, counts: { going: 30, interested: 0, waitlisted: 0, attending: 30 } });
    await renderDetail();

    expect(await screen.findByText("You're on the waitlist")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Leave waitlist"));
    await waitFor(() =>
      expect(mockClient.delete).toHaveBeenCalledWith("/api/v1/events/event-1/rsvp", { authenticated: true }),
    );
  });

  it("sends a single request when Going is double-tapped", async () => {
    serve(detail());
    let release: (v: unknown) => void = () => undefined;
    mockClient.put.mockImplementation(() => new Promise((r) => (release = r)));
    await renderDetail();

    const going = await screen.findByLabelText("Going");
    await fireEvent.press(going);
    await fireEvent.press(going);
    release({ status: "GOING", counts: { going: 4, interested: 5, waitlisted: 0, attending: 4 }, capacity: 30, promotedUserId: null });

    await waitFor(() => expect(mockClient.put).toHaveBeenCalledTimes(1));
  });

  it("shows no actions for an event that has ended", async () => {
    serve(detail({ event: { startsAt: iso(-48), endsAt: iso(-45) } }));
    await renderDetail();
    expect(await screen.findAllByText("This event has ended")).not.toHaveLength(0);
    expect(screen.queryByLabelText("Going")).toBeNull();
    expect(screen.queryByLabelText("Add to calendar")).toBeNull();
  });

  it("tells ticket holders a cancelled event refunds them automatically", async () => {
    serve(detail({ event: { cancelledAt: iso(-1), cancelReason: "Venue flooded" } }), [TYPE], {
      "/api/v1/me/tickets?eventId=event-1": { items: [] },
    });
    await renderDetail();
    expect(await screen.findByText("This event was cancelled")).toBeTruthy();
    expect(screen.getByText("Venue flooded")).toBeTruthy();
    expect(screen.getByText(/refunded in full, fees included/)).toBeTruthy();
    expect(screen.getByLabelText("Cancelled").props.accessibilityState).toEqual(
      expect.objectContaining({ disabled: true }),
    );
  });

  it("shows a disabled Sold out button when no ticket is left", async () => {
    serve(detail(), [{ ...TYPE, quantityAvailable: 0 }]);
    await renderDetail();
    const button = await screen.findByLabelText("Sold out");
    expect(button.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    expect(screen.queryByLabelText("Checkout")).toBeNull();
  });

  it("says when ticket sales open", async () => {
    serve(detail(), [{ ...TYPE, salesStartAt: iso(24 * 5) }]);
    await renderDetail();
    expect(await screen.findByText("Tickets aren't on sale yet.")).toBeTruthy();
    expect(screen.queryByLabelText("Checkout")).toBeNull();
  });
});

describe("Event detail report and manage", () => {
  it("reports the event through a sheet with the chosen reason", async () => {
    serve(detail());
    await renderDetail();

    await fireEvent.press(await screen.findByLabelText("Report event"));
    await fireEvent.press(await screen.findByText("Scam or fraud"));
    await fireEvent.press(screen.getByLabelText("Send report"));

    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/events/event-1/report",
        { reason: "SCAM" },
        { authenticated: true },
      ),
    );
  });

  it("asks for an optional reason before cancelling and says paid tickets are refunded", async () => {
    serve(detail({ item: { canManage: true } }), [TYPE]);
    mockClient.post.mockResolvedValue(detail());
    await renderDetail();

    await fireEvent.press(await screen.findByLabelText("Cancel event"));
    expect(await screen.findByText(/every paid ticket is refunded to the buyer automatically/)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Reason for attendees (optional)"), "Storm warning");
    await fireEvent.press(screen.getAllByLabelText("Cancel event").at(-1)!);

    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/events/event-1/cancel",
        { reason: "Storm warning" },
        { authenticated: true },
      ),
    );
  });
});
