import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";

import {
  EventCard,
  formatEventWhen,
} from "@/features/feed/components/event-card";
import type { EventSummary } from "@/features/feed/types/feed-types";

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("@/features/feed/components/avatar", () => ({ Avatar: () => null }));
jest.mock("@/features/events/components/event-cover", () => ({
  EventCover: () => null,
}));

function makeEvent(overrides: Partial<EventSummary> = {}): EventSummary {
  return {
    eventId: "event-1",
    communityId: "community-1",
    title: "Ethiopian New Year Celebration",
    description: "Join us for the celebration.",
    startsAt: "2026-02-20T17:00:00Z",
    endsAt: "2026-02-20T21:00:00Z",
    timezone: "Europe/London",
    eventMode: "IN_PERSON",
    locationName: "Leeds, United Kingdom",
    status: "PUBLISHED",
    cancelled: false,
    coverMediaId: "cover-1",
    organizerDisplayName: "London Ethiopian Community",
    organizerAvatarMediaId: null,
    organizerId: "organizer-1",
    organizerBusiness: false,
    rsvpCount: 120,
    interestedCount: 45,
    ticketsAvailable: false,
    soldOut: false,
    categoryDisplayName: "Cultural",
    ...overrides,
  };
}

async function renderCard(event: EventSummary, onPress = jest.fn()) {
  await render(
    <EventCard
      eventSummary={event}
      publishedAt={new Date().toISOString()}
      onPress={onPress}
    />,
  );
  return onPress;
}

describe("formatEventWhen", () => {
  it("shows the date and start time in the event timezone", () => {
    const label = formatEventWhen(
      "2026-02-20T17:00:00Z",
      null,
      "Europe/London",
    );
    expect(label).toMatch(/20 February|February 20/); // device locale decides the order
    expect(label).toMatch(/(5:00 PM|17:00)/);
  });

  it("appends the end time for a same-day range", () => {
    const label = formatEventWhen(
      "2026-02-20T17:00:00Z",
      "2026-02-20T21:00:00Z",
      "Europe/London",
    );
    expect(label).toMatch(/(5:00 PM|17:00)/);
    expect(label).toMatch(/(9:00 PM|21:00)/);
  });

  it("keeps the event timezone rather than converting to device time", () => {
    // 17:00 UTC in February is 5:00 PM in London regardless of where the
    // device sits — the label must reflect the event's own timezone.
    const label = formatEventWhen(
      "2026-06-20T17:00:00Z",
      null,
      "Europe/London",
    );
    // BST is UTC+1 — 18:00 London wall time.
    expect(label).toMatch(/(6:00 PM|18:00)/);
  });

  it("falls back gracefully on an invalid timezone", () => {
    expect(() =>
      formatEventWhen("2026-02-20T17:00:00Z", null, "Not/AZone")
    ).not.toThrow();
  });
});

describe("EventCard", () => {
  it("renders the organizer header, badge, date tile and event metadata", async () => {
    await renderCard(makeEvent());
    expect(screen.getByText("London Ethiopian Community")).toBeTruthy();
    expect(screen.getByText("Events")).toBeTruthy();
    expect(screen.getByText("Ethiopian New Year Celebration")).toBeTruthy();
    expect(screen.getByText("FEB")).toBeTruthy();
    expect(screen.getByText("20")).toBeTruthy();
    expect(screen.getByText(/(5:00 PM|17:00) · Leeds, United Kingdom/)).toBeTruthy();
    expect(screen.getByText("120 attending · 45 interested")).toBeTruthy();
  });

  it("invokes onPress when the preview is tapped", async () => {
    const onPress = await renderCard(makeEvent());
    fireEvent.press(
      screen.getByLabelText("View event: Ethiopian New Year Celebration"),
    );
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("shows Online event for online modes instead of a location", async () => {
    await renderCard(makeEvent({ eventMode: "ONLINE_EXTERNAL", locationName: null }));
    expect(screen.getByText(/· Online event/)).toBeTruthy();
  });

  it("renders a Cancelled badge for cancelled events", async () => {
    await renderCard(makeEvent({ cancelled: true }));
    expect(screen.getByText("Cancelled")).toBeTruthy();
  });

  it("renders a Sold out badge for sold-out events", async () => {
    await renderCard(makeEvent({ soldOut: true, ticketsAvailable: true }));
    expect(screen.getByText("Sold out")).toBeTruthy();
  });

  it("omits the participation row when counts are zero or absent", async () => {
    await renderCard(makeEvent({ rsvpCount: 0, interestedCount: 0 }));
    expect(screen.queryByText(/attending/)).toBeNull();
  });

  it("omits participation when interestedCount is absent (older backends)", async () => {
    const event = makeEvent({ rsvpCount: 3 });
    delete event.interestedCount;
    await renderCard(event);
    expect(screen.getByText("3 attending")).toBeTruthy();
  });

  it("counts ticket holders as attending", async () => {
    await renderCard(makeEvent({ rsvpCount: 3, attendingCount: 7, interestedCount: 0 }));
    expect(screen.getByText("7 attending")).toBeTruthy();
  });

  it("falls back when optional fields are missing", async () => {
    await renderCard(
      makeEvent({
        coverMediaId: null,
        locationName: null,
        organizerDisplayName: null,
      }),
    );
    expect(screen.getByText("Organizer")).toBeTruthy();
    expect(screen.getByText(/· Location to be announced/)).toBeTruthy();
  });
});
