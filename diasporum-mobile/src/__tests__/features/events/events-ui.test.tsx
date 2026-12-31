/**
 * Events mobile UI tests — discovery list, empty/error states, detail RSVP
 * interaction and create-screen validation against a mocked API client.
 */

import React from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import EventsScreen from "@/features/events/screens/events-screen";
import { EventsBottomNav } from "@/features/events/components/events-bottom-nav";
import EventDetailScreen from "@/features/events/screens/event-detail-screen";
import CreateEventScreen from "@/features/events/screens/create-event-screen";
import EditEventScreen from "@/features/events/screens/edit-event-screen";
import EventParticipantsScreen from "@/features/events/screens/event-participants-screen";
import { deviceTimezone, zonedToUtc } from "@/features/events/utils/event-time";
import { ApiError } from "@/core/api/api-error";
import { handedOffServerData } from "@/shared/payments/payment-page-handoff";
import type {
  CreateEventRequest,
  EventDetail,
  EventItem,
  EventRow,
} from "@/features/events/types/event-types";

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
let mockParams: Record<string, string> = {};
/** Value reported by the mocked native date/time picker (null = dismissed). */
let mockPickerDate: Date | null = null;

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: async () => ({ granted: true }),
  launchImageLibraryAsync: async () => ({ canceled: true }),
}));

// Native picker mock: renders a "Confirm picker" button that reports
// mockPickerDate through the component's onChange callback.
jest.mock("@react-native-community/datetimepicker", () => {
  const ReactActual = jest.requireActual<typeof import("react")>("react");
  const { Pressable } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return {
    __esModule: true,
    default: ({
      onChange,
    }: {
      onChange: (event: { type: string }, date?: Date) => void;
    }) =>
      ReactActual.createElement(Pressable, {
        accessibilityLabel: "Confirm picker",
        onPress: () => onChange({ type: "set" }, mockPickerDate ?? undefined),
      }),
  };
});

jest.mock("expo-router", () => {
  const ReactActual = jest.requireActual<typeof import("react")>("react");
  return {
    useRouter: () => mockRouter,
    router: mockRouter,
    useLocalSearchParams: () => mockParams,
    usePreventRemove: jest.fn(),
    useFocusEffect: (effect: () => void) =>
      ReactActual.useEffect(effect, [effect]),
  };
});

function baseSession() {
  return {
    activeCommunityId: "community-1" as string | null,
    access: {
      defaultCommunityId: "community-1" as string | null,
      activeCommunityId: "community-1" as string | null,
      communities: [
        {
          communityId: "community-1",
          communityName: "Ethiopians in Berlin",
          accessType: "DEFAULT" as "DEFAULT" | "ORIGIN_EXTENDED",
          originCountryId: "country-et",
          destinationCountryId: "country-de",
          modules: {},
        },
      ],
    },
    memberships: [
      {
        communityId: "community-1",
        userId: "user-1",
        role: "MEMBER",
        status: "ACTIVE" as "ACTIVE" | "LEFT" | "SUSPENDED",
        joinedAt: "2026-10-01T00:00:00Z",
      },
    ],
    profile: {
      displayName: "Sara T.",
      username: "sara",
      profileCompleted: true,
      originCountryId: "country-et",
      currentCountryId: "country-de",
    },
  };
}

let mockSession = baseSession();

jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: mockSession,
    isLoading: false,
  }),
}));

const CATEGORY = {
  id: "category-1",
  countryId: null,
  categoryKey: "social",
  displayName: "Social",
  sortOrder: 1,
};

function makeItem(
  overrides: {
    event?: Partial<EventRow>;
    item?: Partial<Omit<EventItem, "event">>;
  } = {},
): EventItem {
  const event: EventRow = {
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
    startsAt: "2027-11-20T17:30:00Z",
    endsAt: null,
    timezone: "Europe/Berlin",
    locationName: "Community hall",
    externalUrl: null,
    capacity: 30,
    status: "PUBLISHED",
    publishedAt: "2026-10-01T00:00:00Z",
    cancelledAt: null,
    cancelReason: null,
    createdAt: "2026-10-01T00:00:00Z",
    updatedAt: "2026-10-01T00:00:00Z",
    coverMediaId: null,
    voiceRoomId: null,
    ...overrides.event,
  };
  return {
    event,
    category: CATEGORY,
    counts: { going: 3, interested: 5, waitlisted: 0, attending: 3 },
    myRsvp: null,
    saved: false,
    canManage: false,
    soldOut: false,
    ...overrides.item,
  };
}

const DETAIL: EventDetail = {
  ...makeItem(),
  organizer: {
    id: "profile-1",
    username: "sara",
    displayName: "Sara T.",
    avatarMediaId: null,
  },
  businessAccountName: null,
};

const PARTICIPANTS = {
  items: [
    {
      profile: {
        id: "p2",
        username: "abe",
        displayName: "Abe B.",
        avatarMediaId: null,
      },
      rsvpStatus: "GOING",
    },
  ],
  counts: { going: 3, interested: 5, waitlisted: 0, attending: 3 },
  page: 0,
  size: 6,
};

let currentDetail: EventDetail = { ...DETAIL };

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockPickerDate = null;
  mockSession = baseSession();
  currentDetail = { ...DETAIL };
  mockClient.get.mockImplementation((url: string) => {
    if (url === "/api/v1/events/categories") {
      return Promise.resolve({ items: [CATEGORY] });
    }
    if (url === "/api/v1/communities/community-1") {
      return Promise.resolve({
        id: "community-1",
        name: "Ethiopians in Berlin",
        slug: "ethiopians-berlin",
        originCountryId: "country-et",
        destinationCountryId: "country-de",
        description: null,
        active: true,
      });
    }
    if (url === "/api/v1/business-accounts") {
      return Promise.resolve({ items: [] });
    }
    if (url.startsWith("/api/v1/events?")) {
      return Promise.resolve({ items: [makeItem()], nextCursor: null });
    }
    if (url === "/api/v1/events/event-1") {
      return Promise.resolve(currentDetail);
    }
    if (url.startsWith("/api/v1/events/event-1/participants")) {
      return Promise.resolve(PARTICIPANTS);
    }
    return Promise.resolve({ items: [] });
  });
  mockClient.put.mockImplementation(
    (url: string, body: { status?: string }) => {
      if (url === "/api/v1/events/event-1/rsvp" && body?.status) {
        currentDetail = { ...currentDetail, myRsvp: body.status as never };
        return Promise.resolve({
          status: body.status,
          counts: { going: 4, interested: 5, waitlisted: 0, attending: 4 },
          capacity: 30,
          promotedUserId: null,
        });
      }
      return Promise.resolve({});
    },
  );
  mockClient.post.mockResolvedValue({});
});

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

describe("Events discovery screen", () => {
  it("renders the discovery list from the API", async () => {
    await renderScreen(<EventsScreen />);

    expect(await screen.findByText("Coffee night")).toBeTruthy();
    expect(screen.getAllByText("Social").length).toBeGreaterThan(0);
    expect(screen.getByText("Next up")).toBeTruthy();
    expect(screen.getByText("3 attending · 5 interested")).toBeTruthy();
    // No ticket summary — the card must not invent a price.
    expect(screen.queryByText(/^From /)).toBeNull();
  });

  it("shows the host community and the server's ticket price on cards", async () => {
    const priced = makeItem({
      item: {
        communityName: "Ethiopians in Berlin",
        tickets: {
          priceFrom: 15,
          currencyCode: "EUR",
          fewLeft: true,
          refundPolicy: "NO_REFUNDS",
          refundUntil: null,
        },
      },
    });
    const free = makeItem({
      event: { id: "event-2", title: "Free bazaar", startsAt: "2027-11-28T10:00:00Z" },
      item: {
        tickets: {
          priceFrom: 0,
          currencyCode: "EUR",
          fewLeft: false,
          refundPolicy: "NO_REFUNDS",
          refundUntil: null,
        },
      },
    });
    mockClient.get.mockImplementation((url: string) =>
      url.startsWith("/api/v1/events?")
        ? Promise.resolve({ items: [priced, free], nextCursor: null })
        : Promise.resolve({ items: [] }),
    );

    await renderScreen(<EventsScreen />);

    expect(await screen.findByText("From €15.00")).toBeTruthy();
    expect(screen.getByText("Ethiopians in Berlin")).toBeTruthy();
    expect(screen.getByText("Selling fast")).toBeTruthy();
    expect(screen.getByText("Later")).toBeTruthy();
    expect(screen.getByText("Free · 3 attending")).toBeTruthy();
  });

  it("filters by free tickets and by a chosen community", async () => {
    await renderScreen(<EventsScreen />);
    await screen.findByText("Coffee night");

    await fireEvent.press(screen.getByLabelText("Free"));
    await waitFor(() =>
      expect(mockClient.get).toHaveBeenCalledWith(
        expect.stringContaining("free=true"),
        { authenticated: true },
      ),
    );

    await fireEvent.press(screen.getByLabelText("Community: all my communities. Change community"));
    await fireEvent.press(await screen.findByLabelText("Ethiopians in Berlin"));
    await waitFor(() =>
      expect(mockClient.get).toHaveBeenCalledWith(
        expect.stringContaining("communityId=community-1"),
        { authenticated: true },
      ),
    );
  });

  it("opens My events from the header and toggles the segmented quick filters", async () => {
    await renderScreen(<EventsScreen />);
    await screen.findByText("Coffee night");

    await fireEvent.press(screen.getByLabelText("My events"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/events/my");

    // Short visible labels; screen readers hear the full window name.
    expect(screen.getByText("Weekend")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Today"));
    expect(screen.getByLabelText("Today").props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByLabelText("Next 7 days"));
    expect(screen.getByLabelText("Today").props.accessibilityState.selected).toBe(false);
    expect(screen.getByLabelText("Next 7 days").props.accessibilityState.selected).toBe(true);
  });

  it("opens the event detail when a card is pressed", async () => {
    await renderScreen(<EventsScreen />);

    await fireEvent.press(await screen.findByText("Coffee night"));

    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenCalledWith("/(app)/events/event-1");
    });
  });

  it("shows the empty state when discovery returns no events", async () => {
    mockClient.get.mockImplementation((url: string) =>
      url.startsWith("/api/v1/events?")
        ? Promise.resolve({ items: [], nextCursor: null })
        : Promise.resolve({ items: [] }),
    );

    await renderScreen(<EventsScreen />);

    expect(await screen.findByText("No upcoming events yet")).toBeTruthy();
    expect(screen.getByLabelText("Create an event")).toBeTruthy();
  });

  it("shows the error state with a retry action when loading fails", async () => {
    mockClient.get.mockImplementation((url: string) =>
      url.startsWith("/api/v1/events?")
        ? Promise.reject(new Error("network down"))
        : Promise.resolve({ items: [] }),
    );

    await renderScreen(<EventsScreen />);

    expect(await screen.findByText("Couldn't load events")).toBeTruthy();
    expect(screen.getByLabelText("Try again")).toBeTruthy();
  });
});

describe("Event detail screen", () => {
  beforeEach(() => {
    mockParams = { id: "event-1" };
  });

  it("renders event details, participants and organizer", async () => {
    await renderScreen(<EventDetailScreen />);

    expect(await screen.findByText("Coffee night")).toBeTruthy();
    expect(screen.getByText("Saturday 20 Nov · 18:30")).toBeTruthy();
    expect(screen.getByText("Community hall")).toBeTruthy();
    expect(screen.getByText("3 attending of 30 · 5 interested")).toBeTruthy();
    expect(screen.getByText("Sara T.")).toBeTruthy();
    expect(screen.getByText("Abe B.")).toBeTruthy();
    expect(screen.getByLabelText("View all participants")).toBeTruthy();
  });

  it("opens the participant browser from the detail screen", async () => {
    await renderScreen(<EventDetailScreen />);

    await fireEvent.press(
      await screen.findByLabelText("View all participants"),
    );

    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenCalledWith(
        "/(app)/events/participants/event-1",
      );
    });
  });

  it("sends the RSVP request when Going is pressed", async () => {
    await renderScreen(<EventDetailScreen />);

    await fireEvent.press(await screen.findByLabelText("Going"));

    await waitFor(() => {
      expect(mockClient.put).toHaveBeenCalledWith(
        "/api/v1/events/event-1/rsvp",
        { status: "GOING" },
        { authenticated: true },
      );
    });
    await waitFor(() => {
      expect(screen.getByText("You're going")).toBeTruthy();
    });
    expect(screen.getByLabelText("Can't go")).toBeTruthy();
  });

  it("saves and unsaves the event through the header toggle", async () => {
    await renderScreen(<EventDetailScreen />);

    await fireEvent.press(await screen.findByLabelText("Save event"));

    await waitFor(() => {
      expect(mockClient.put).toHaveBeenCalledWith(
        "/api/v1/events/event-1/save",
        {},
        { authenticated: true },
      );
    });
    expect(
      await screen.findByLabelText("Remove from saved events"),
    ).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Remove from saved events"));
    await waitFor(() => {
      expect(mockClient.delete).toHaveBeenCalledWith(
        "/api/v1/events/event-1/save",
        { authenticated: true },
      );
    });
  });

  it("shows the error state when the detail request fails", async () => {
    mockClient.get.mockRejectedValue(new Error("network down"));

    await renderScreen(<EventDetailScreen />);

    expect(await screen.findByText("We couldn't load this event. Please try again.")).toBeTruthy();
  });
});

describe("Event detail ticketing", () => {
  const TICKET_TYPE = {
    id: "type-1",
    eventId: "event-1",
    name: "General admission",
    description: "Entry for one",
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

  beforeEach(() => {
    mockParams = { id: "event-1" };
  });

  const QUOTE = {
    currencyCode: "EUR",
    quantity: 2,
    subtotalAmount: 50,
    platformFeeAmount: 3.5,
    totalAmount: 53.5,
    feePaidBy: "BUYER_PAYS",
  };

  function withTickets(extra: Record<string, unknown> = {}) {
    const baseGet = mockClient.get.getMockImplementation() as (u: string) => Promise<unknown>;
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/events/event-1/ticket-types") {
        return Promise.resolve({ items: [TICKET_TYPE] });
      }
      if (url.startsWith("/api/v1/events/event-1/tickets/quote?")) {
        return Promise.resolve(QUOTE);
      }
      return url in extra ? Promise.resolve(extra[url]) : baseGet(url);
    });
  }

  it("shows no price and no checkout bar for a non-ticketed event", async () => {
    await renderScreen(<EventDetailScreen />);

    expect(await screen.findByText("Coffee night")).toBeTruthy();
    expect(screen.queryByText("Free")).toBeNull();
    expect(screen.queryByLabelText("Checkout")).toBeNull();
    expect(mockClient.get).toHaveBeenCalledWith(
      "/api/v1/events/event-1/ticket-types",
      { authenticated: true },
    );
  });

  it("totals the selection from the server, reserves it and opens checkout", async () => {
    withTickets();
    mockClient.post.mockImplementation((url: string) =>
      url === "/api/v1/events/event-1/tickets/reserve"
        ? Promise.resolve({
            id: "res-1",
            eventId: "event-1",
            ticketTypeId: "type-1",
            quantity: 2,
            status: "ACTIVE",
            expiresAt: "2030-01-01T00:15:00Z",
          })
        : Promise.resolve({}),
    );

    await renderScreen(<EventDetailScreen />);
    expect(await screen.findByText("General admission")).toBeTruthy();
    expect(screen.getAllByText("€25.00").length).toBeGreaterThan(0);
    // Nothing chosen yet: the bar's button leads to the ticket types.
    expect(screen.getByLabelText("Get tickets").props.accessibilityState).toEqual(
      expect.objectContaining({ disabled: false }),
    );

    await fireEvent.press(screen.getByLabelText("More General admission tickets"));
    await fireEvent.press(screen.getByLabelText("More General admission tickets"));
    expect(await screen.findByText("€53.50")).toBeTruthy();
    expect(screen.getByText("2 tickets · incl. €3.50 fee")).toBeTruthy();
    expect(mockClient.get).toHaveBeenCalledWith(
      "/api/v1/events/event-1/tickets/quote?ticketTypeId=type-1&quantity=2",
      { authenticated: true },
    );

    await fireEvent.press(screen.getByLabelText("Checkout"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/events/event-1/tickets/reserve",
        { ticketTypeId: "type-1", quantity: 2 },
        { authenticated: true },
      ),
    );
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalled());
    // The hold's details go to checkout in memory; a link can't set them, so the route has ids only.
    expect(mockRouter.push.mock.calls.at(-1)?.[0]).toBe("/(app)/events/checkout/res-1?eventId=event-1");
    expect(handedOffServerData("ticketHold", "res-1")).toEqual(
      expect.objectContaining({ id: "res-1", ticketTypeId: "type-1", quantity: 2, expiresAt: "2030-01-01T00:15:00Z" }),
    );
  });

  it("prices the idle bar from the tickets that can still be bought", async () => {
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/events/event-1/ticket-types") {
        return Promise.resolve({
          items: [
            { ...TICKET_TYPE, id: "early", name: "Early bird", priceAmount: 12, quantityAvailable: 0 },
            TICKET_TYPE,
          ],
        });
      }
      return url === "/api/v1/events/event-1" ? Promise.resolve(currentDetail) : Promise.resolve({ items: [] });
    });

    await renderScreen(<EventDetailScreen />);

    expect(await screen.findByText("Choose your tickets")).toBeTruthy();
    expect(screen.queryByText("From €12.00")).toBeNull();
    expect(screen.getAllByText("€25.00").length).toBe(2);
  });

  it("resumes an unpaid order instead of taking a second hold", async () => {
    withTickets({
      "/api/v1/events/event-1/tickets/resume": {
        reservation: {
          id: "res-0",
          eventId: "event-1",
          ticketTypeId: "type-1",
          quantity: 1,
          status: "ACTIVE",
          expiresAt: "2030-01-01T00:15:00Z",
        },
        orderId: "order-0",
      },
    });

    await renderScreen(<EventDetailScreen />);
    await fireEvent.press(await screen.findByLabelText("Resume checkout"));

    await waitFor(() => expect(mockRouter.push).toHaveBeenCalled());
    expect(String(mockRouter.push.mock.calls.at(-1)?.[0])).toContain("orderId=order-0");
    expect(mockClient.post).not.toHaveBeenCalled();
  });

  it("follows a personal organiser from the detail screen", async () => {
    currentDetail = {
      ...currentDetail,
      organizerStats: { publishedEvents: 4, followed: false },
    };

    await renderScreen(<EventDetailScreen />);
    expect(await screen.findByText("Organiser · 4 events")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Follow Sara T."));

    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/social/follows/profile-1",
        {},
        { authenticated: true },
      ),
    );
    expect(screen.getByLabelText("Unfollow Sara T.")).toBeTruthy();
  });

  it("maps a sold-out reservation to friendly copy", async () => {
    withTickets();
    mockClient.post.mockImplementation((url: string) =>
      url === "/api/v1/events/event-1/tickets/reserve"
        ? Promise.reject(
            new ApiError({
              code: "UNKNOWN",
              httpStatus: 409,
              message: "TICKETS_SOLD_OUT",
              backendCode: "TICKETS_SOLD_OUT",
            }),
          )
        : Promise.resolve({}),
    );

    await renderScreen(<EventDetailScreen />);
    await fireEvent.press(await screen.findByLabelText("More General admission tickets"));
    await fireEvent.press(screen.getByLabelText("Checkout"));
    expect(
      await screen.findByText(/there aren't enough tickets left/),
    ).toBeTruthy();
    expect(mockRouter.push).not.toHaveBeenCalledWith(
      expect.stringContaining("/checkout/"),
    );
  });
});

describe("Create event screen", () => {
  // The wizard: Audience → Details → Review. The "Your community" audience
  // radio is preselected for the active community, so Continue advances
  // straight to the form.
  async function advanceToDetails() {
    await waitFor(() =>
      expect(screen.getByLabelText("Your community")).toBeTruthy(),
    );
    await fireEvent.press(screen.getByLabelText("Continue"));
    await screen.findByPlaceholderText("Ethiopian coffee night");
  }

  /** Fills the Details step with a valid in-person event. */
  async function fillDetails() {
    await fireEvent.changeText(
      screen.getByPlaceholderText("Ethiopian coffee night"),
      "Coffee night",
    );
    await fireEvent.changeText(
      screen.getByPlaceholderText("What is happening, and who is it for?"),
      "An evening together",
    );
    await fireEvent.press(screen.getByLabelText("Social"));
    mockPickerDate =
      zonedToUtc("2027-11-20", "18:30", deviceTimezone()) ?? new Date();
    await fireEvent.press(screen.getByLabelText("Start date"));
    await fireEvent.press(screen.getByLabelText("Confirm picker"));
    await fireEvent.press(screen.getByLabelText("Start time"));
    await fireEvent.press(screen.getByLabelText("Confirm picker"));
    await fireEvent.press(screen.getByLabelText("Timezone"));
    await fireEvent.changeText(
      screen.getByLabelText("Search city, region or GMT offset"),
      "Berlin",
    );
    await fireEvent.press(await screen.findByLabelText("Berlin"));
    await fireEvent.changeText(
      screen.getByPlaceholderText("Community hall, Berlin"),
      "Community hall",
    );
  }

  it("validates the form and blocks submission without a title", async () => {
    await renderScreen(<CreateEventScreen />);
    await advanceToDetails();

    await fireEvent.press(screen.getByLabelText("Continue"));

    expect(await screen.findByText("Enter a title.")).toBeTruthy();
    expect(mockClient.post).not.toHaveBeenCalled();
  });

  it("requires an online link for online events", async () => {
    await renderScreen(<CreateEventScreen />);
    await advanceToDetails();

    await fireEvent.changeText(
      screen.getByPlaceholderText("Ethiopian coffee night"),
      "Movie night",
    );
    await fireEvent.changeText(
      screen.getByPlaceholderText("What is happening, and who is it for?"),
      "A cozy evening",
    );
    await fireEvent.press(screen.getByLabelText("Social"));
    // native pickers: open the field, confirm the mocked picker value
    mockPickerDate =
      zonedToUtc("2027-11-20", "18:30", deviceTimezone()) ?? new Date();
    await fireEvent.press(screen.getByLabelText("Start date"));
    await fireEvent.press(screen.getByLabelText("Confirm picker"));
    await fireEvent.press(screen.getByLabelText("Start time"));
    await fireEvent.press(screen.getByLabelText("Confirm picker"));
    await fireEvent.press(screen.getByLabelText("Online (external)"));

    await fireEvent.press(screen.getByLabelText("Continue"));

    expect(
      await screen.findByText("Enter the online event link."),
    ).toBeTruthy();
    expect(mockClient.post).not.toHaveBeenCalled();
  });

  it("submits picker-selected date/time interpreted in the event timezone", async () => {
    mockClient.post.mockImplementation((url: string) =>
      url === "/api/v1/events" ? Promise.resolve(DETAIL) : Promise.resolve({}),
    );

    await renderScreen(<CreateEventScreen />);
    await advanceToDetails();

    await fireEvent.changeText(
      screen.getByPlaceholderText("Ethiopian coffee night"),
      "Coffee night",
    );
    await fireEvent.changeText(
      screen.getByPlaceholderText("What is happening, and who is it for?"),
      "An evening together",
    );
    await fireEvent.press(screen.getByLabelText("Social"));
    mockPickerDate =
      zonedToUtc("2027-11-20", "18:30", deviceTimezone()) ?? new Date();
    await fireEvent.press(screen.getByLabelText("Start date"));
    await fireEvent.press(screen.getByLabelText("Confirm picker"));
    await fireEvent.press(screen.getByLabelText("Start time"));
    await fireEvent.press(screen.getByLabelText("Confirm picker"));
    await fireEvent.press(screen.getByLabelText("Timezone"));
    await fireEvent.changeText(
      screen.getByLabelText("Search city, region or GMT offset"),
      "Berlin",
    );
    await fireEvent.press(await screen.findByLabelText("Berlin"));
    await fireEvent.changeText(
      screen.getByPlaceholderText("Community hall, Berlin"),
      "Community hall",
    );

    // Details valid → advance to the Review step, then submit.
    await fireEvent.press(screen.getByLabelText("Continue"));
    await fireEvent.press(
      await screen.findByLabelText("Create event"),
    );

    // 18:30 wall-clock in Europe/Berlin (CET, UTC+1) = 17:30Z
    await waitFor(() => {
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/events",
        expect.objectContaining({ startsAt: "2027-11-20T17:30:00.000Z" }),
        { authenticated: true },
      );
    });
    await waitFor(() => {
      expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/events/event-1");
    });
  });

  it("requires an organising community before continuing", async () => {
    mockSession = {
      ...baseSession(),
      memberships: [],
      access: {
        defaultCommunityId: null,
        activeCommunityId: null,
        communities: [],
      },
      activeCommunityId: null,
    };

    await renderScreen(<CreateEventScreen />);

    expect(
      await screen.findByText("You are not a member of any community."),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Continue"));
    expect(
      await screen.findByText("Choose where this should be shared."),
    ).toBeTruthy();
    expect(screen.queryByPlaceholderText("Ethiopian coffee night")).toBeNull();
  });

  it("submits the organising community chosen in the picker", async () => {
    const second = baseSession();
    second.access.communities.push({
      communityId: "community-2",
      communityName: "Nigerians in Berlin",
      accessType: "ORIGIN_EXTENDED" as const,
      originCountryId: "country-ng",
      destinationCountryId: "country-de",
      modules: {},
    });
    second.memberships.push({
      communityId: "community-2",
      userId: "user-1",
      role: "MEMBER",
      status: "ACTIVE" as const,
      joinedAt: "2026-10-01T00:00:00Z",
    });
    mockSession = second;
    mockClient.post.mockImplementation((url: string) =>
      url === "/api/v1/events" ? Promise.resolve(DETAIL) : Promise.resolve({}),
    );

    await renderScreen(<CreateEventScreen />);

    // The "Select communities" radio opens the picker sheet — the first pick
    // becomes the organising community.
    await fireEvent.press(await screen.findByLabelText("Select communities"));
    await fireEvent.press(await screen.findByLabelText("Nigerians in Berlin"));
    await fireEvent.press(await screen.findByLabelText("Done"));

    await fireEvent.press(screen.getByLabelText("Continue"));
    await screen.findByPlaceholderText("Ethiopian coffee night");
    await fillDetails();
    await fireEvent.press(screen.getByLabelText("Continue"));
    await fireEvent.press(await screen.findByLabelText("Create event"));

    await waitFor(() => {
      const call = mockClient.post.mock.calls.find(
        (c) => c[0] === "/api/v1/events",
      );
      expect(call?.[1]).toEqual(
        expect.objectContaining({ communityId: "community-2" }),
      );
    });
  });

  it("maps the country audience choice to the COUNTRY scope", async () => {
    mockClient.post.mockImplementation((url: string) =>
      url === "/api/v1/events" ? Promise.resolve(DETAIL) : Promise.resolve({}),
    );

    await renderScreen(<CreateEventScreen />);
    await waitFor(() =>
      expect(screen.getByLabelText("Your community")).toBeTruthy(),
    );
    await fireEvent.press(
      screen.getByLabelText("All communities in the same current country"),
    );
    await fireEvent.press(screen.getByLabelText("Continue"));
    await screen.findByPlaceholderText("Ethiopian coffee night");
    await fillDetails();
    await fireEvent.press(screen.getByLabelText("Continue"));
    await fireEvent.press(await screen.findByLabelText("Create event"));

    await waitFor(() => {
      const call = mockClient.post.mock.calls.find(
        (c) => c[0] === "/api/v1/events",
      );
      expect(call?.[1]).toEqual(
        expect.objectContaining({ visibilityScope: "COUNTRY" }),
      );
    });
  });

  it("never submits unsupported targeting fields", async () => {
    mockClient.post.mockImplementation((url: string) =>
      url === "/api/v1/events" ? Promise.resolve(DETAIL) : Promise.resolve({}),
    );

    await renderScreen(<CreateEventScreen />);
    await advanceToDetails();
    await fillDetails();
    await fireEvent.press(screen.getByLabelText("Continue"));
    await fireEvent.press(await screen.findByLabelText("Create event"));

    await waitFor(() => {
      const call = mockClient.post.mock.calls.find(
        (c) => c[0] === "/api/v1/events",
      );
      expect(call).toBeTruthy();
      const body = call?.[1] as Record<string, unknown>;
      expect(body).not.toHaveProperty("targetMode");
      expect(body).not.toHaveProperty("targetCommunityIds");
      expect(body).not.toHaveProperty("additionalCommunityIds");
      // Every key must be part of CreateEventRequest — nothing extra leaks.
      const allowed = new Set<keyof CreateEventRequest>([
        "communityId",
        "visibilityScope",
        "publicListing",
        "communityIds",
        "categoryId",
        "countryTopicCategoryId",
        "title",
        "description",
        "eventMode",
        "startsAt",
        "endsAt",
        "timezone",
        "locationName",
        "externalUrl",
        "capacity",
        "coverMediaId",
        "businessAccountId",
        "draft",
      ]);
      expect(Object.keys(body).every((k) => allowed.has(k as never))).toBe(
        true,
      );
    });
  });

  it("shows the server error when creation is rejected", async () => {
    mockClient.post.mockImplementation((url: string) =>
      url === "/api/v1/events"
        ? Promise.reject(
            new ApiError({
              code: "VALIDATION_ERROR",
              httpStatus: 422,
              message: "EVENT_COMMUNITY_MEMBERSHIP_REQUIRED",
              userMessage: "You are not a member of this community.",
              backendCode: "EVENT_COMMUNITY_MEMBERSHIP_REQUIRED",
            }),
          )
        : Promise.resolve({}),
    );

    await renderScreen(<CreateEventScreen />);
    await advanceToDetails();
    await fillDetails();
    await fireEvent.press(screen.getByLabelText("Continue"));
    await fireEvent.press(await screen.findByLabelText("Create event"));

    expect(
      await screen.findByText("You are not a member of this community."),
    ).toBeTruthy();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
});

describe("Edit event screen", () => {
  beforeEach(() => {
    mockParams = { id: "event-1" };
    mockClient.patch.mockImplementation((url: string) =>
      url === "/api/v1/events/event-1"
        ? Promise.resolve(currentDetail)
        : Promise.resolve({}),
    );
  });

  it("restores the organising community and existing visibility", async () => {
    await renderScreen(<EditEventScreen />);

    // The session access context supplies the community name — no extra fetch.
    expect(await screen.findByText("Organising community")).toBeTruthy();
    expect(await screen.findByText("Ethiopians in Berlin")).toBeTruthy();
    expect(screen.getByLabelText("Your community")).toBeTruthy();
    expect(
      screen.getByLabelText("All communities in the same current country"),
    ).toBeTruthy();
  });

  it("patches changed fields without community or targeting fields", async () => {
    await renderScreen(<EditEventScreen />);

    await screen.findByText("Ethiopians in Berlin");
    await fireEvent.changeText(
      screen.getByDisplayValue("Coffee night"),
      "Coffee night — updated",
    );
    await fireEvent.press(screen.getByLabelText("Save changes"));

    await waitFor(() => {
      const call = mockClient.patch.mock.calls.find(
        (c) => c[0] === "/api/v1/events/event-1",
      );
      expect(call).toBeTruthy();
      const body = call?.[1] as Record<string, unknown>;
      expect(body).toEqual(
        expect.objectContaining({ title: "Coffee night — updated" }),
      );
      // The PATCH contract has no community/targeting fields to send.
      expect(body).not.toHaveProperty("communityId");
      expect(body).not.toHaveProperty("targetMode");
      expect(body).not.toHaveProperty("targetCommunityIds");
      expect(body).not.toHaveProperty("additionalCommunityIds");
    });
    await waitFor(() => {
      expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/events/event-1");
    });
  });

  it("switches the visibility scope through the existing contract", async () => {
    await renderScreen(<EditEventScreen />);

    await screen.findByText("Ethiopians in Berlin");
    await fireEvent.press(
      await screen.findByLabelText(
        "All communities in the same current country",
      ),
    );
    await fireEvent.press(screen.getByLabelText("Save changes"));

    await waitFor(() => {
      const call = mockClient.patch.mock.calls.find(
        (c) => c[0] === "/api/v1/events/event-1",
      );
      expect(call).toBeTruthy();
      const body = call?.[1] as Record<string, unknown>;
      expect(body).toEqual(
        expect.objectContaining({ visibilityScope: "COUNTRY" }),
      );
      expect(body).not.toHaveProperty("communityId");
    });
  });
});

describe("Event participants screen", () => {
  beforeEach(() => {
    mockParams = { id: "event-1" };
  });

  it("browses participants page by page and filters by RSVP status", async () => {
    const page0 = {
      items: Array.from({ length: 20 }, (_, i) => ({
        profile: {
          id: `p${i}`,
          username: `member${i}`,
          displayName: `Member ${i}`,
          avatarMediaId: null,
        },
        rsvpStatus: "GOING",
      })),
      counts: { going: 21, interested: 5, waitlisted: 0, attending: 21 },
      page: 0,
      size: 20,
    };
    const page1 = {
      items: [
        {
          profile: {
            id: "p20",
            username: "kebede",
            displayName: "Kebede T.",
            avatarMediaId: null,
          },
          rsvpStatus: "WAITLISTED",
        },
      ],
      counts: { going: 21, interested: 5, waitlisted: 1, attending: 21 },
      page: 1,
      size: 20,
    };
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/events/categories") {
        return Promise.resolve({ items: [CATEGORY] });
      }
      if (url === "/api/v1/events/event-1") {
        return Promise.resolve(currentDetail);
      }
      if (url.startsWith("/api/v1/events/event-1/participants")) {
        const page = url.endsWith("page=0&size=20") ? 0 : 1;
        return Promise.resolve(page === 0 ? page0 : page1);
      }
      return Promise.resolve({ items: [] });
    });

    await renderScreen(<EventParticipantsScreen />);

    expect(await screen.findByText("Member 0")).toBeTruthy();
    expect(screen.getByText("Coffee night")).toBeTruthy(); // event title header

    await fireEvent.press(screen.getByLabelText("Load more participants"));
    expect(await screen.findByText("Kebede T.")).toBeTruthy();
    // "Waitlisted" appears both as a filter chip and as the row's status badge
    expect(screen.getAllByText("Waitlisted").length).toBeGreaterThan(1);

    // status filter restarts browsing at page 0 with status=GOING
    await fireEvent.press(screen.getByLabelText("Going"));
    await waitFor(() => {
      expect(mockClient.get).toHaveBeenCalledWith(
        "/api/v1/events/event-1/participants?status=GOING&page=0&size=20",
        { authenticated: true },
      );
    });
  });

  const participant = (i: number, status = "GOING") => ({
    profile: { id: `p${i}`, username: `member${i}`, displayName: i % 2 ? `Member ${i}` : null, avatarMediaId: null },
    rsvpStatus: status,
  });

  function routeParticipants(items: unknown[], counts = { going: items.length, interested: 0, waitlisted: 0, attending: items.length }) {
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/events/categories") return Promise.resolve({ items: [CATEGORY] });
      if (url === "/api/v1/events/event-1") return Promise.resolve(currentDetail);
      if (url.startsWith("/api/v1/events/event-1/participants")) {
        return Promise.resolve({ items, counts, page: 0, size: 20 });
      }
      return Promise.resolve({ items: [] });
    });
  }

  it("searches the people loaded so far and shows counts on the filters", async () => {
    routeParticipants([participant(1), participant(2), participant(3)], { going: 2, interested: 1, waitlisted: 0, attending: 2 });
    await renderScreen(<EventParticipantsScreen />);
    expect(await screen.findByText("Member 1")).toBeTruthy();
    expect(screen.getByText("@member2")).toBeTruthy();
    // Counts sit beside the filter names without changing the names.
    expect(screen.getByLabelText("Going")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Search participants"), "member3");
    expect(screen.queryByText("Member 1")).toBeNull();
    expect(screen.getByText("Member 3")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Search participants"), "zzz");
    expect(await screen.findByText("No match")).toBeTruthy();
  });

  it("keeps offering more people after a short page, because blocked people are hidden after paging", async () => {
    // 18 of 20 came back (two blocked), yet 25 people are going.
    routeParticipants(
      Array.from({ length: 18 }, (_, i) => participant(i)),
      { going: 25, interested: 0, waitlisted: 0, attending: 25 },
    );
    await renderScreen(<EventParticipantsScreen />);
    expect(await screen.findByLabelText("Load more participants")).toBeTruthy();
  });

  it("says who is listed and offers no load-more when everyone is shown", async () => {
    routeParticipants([participant(1)]);
    await renderScreen(<EventParticipantsScreen />);
    expect(await screen.findByText(/Only people who can see this event are listed/)).toBeTruthy();
    expect(screen.queryByLabelText("Load more participants")).toBeNull();
  });

  it("shows a friendly empty state", async () => {
    routeParticipants([]);
    await renderScreen(<EventParticipantsScreen />);
    expect(await screen.findByText("No one yet")).toBeTruthy();
  });
});

describe("Events bottom nav", () => {
  it("navigates to Saved, Create, the ticket wallet and Account", async () => {
    await renderScreen(<EventsBottomNav active="discover" />);

    await fireEvent.press(screen.getByLabelText("Saved"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/events/saved");

    await fireEvent.press(screen.getByLabelText("Create event"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/events/create");

    await fireEvent.press(screen.getByLabelText("Tickets"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/events/tickets");

    await fireEvent.press(screen.getByLabelText("Account"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/(tabs)/profile");
  });
});
