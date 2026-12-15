import {
  appliedFilterChips,
  dateWindow,
  discoverEmptyCopy,
  QUICK_DATES,
} from "@/features/events/utils/event-discovery";
import { EMPTY_FILTER_SELECTION } from "@/features/events/components/event-filter-drawer";
import { groupMyEvents, groupSavedEvents } from "@/features/events/utils/event-groups";
import { zoneNote } from "@/features/events/utils/event-time";
import type { EventItem, EventRow } from "@/features/events/types/event-types";

/** Local-time constructor so the assertions hold in any machine time zone. */
const local = (y: number, mo: number, d: number, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi);

describe("dateWindow", () => {
  it("has no bounds for any day", () => {
    expect(dateWindow("ANY", local(2026, 12, 15))).toEqual({});
  });

  it("runs Today from now to the viewer's midnight", () => {
    const now = local(2026, 12, 15, 9, 30);
    const w = dateWindow("TODAY", now);
    expect(new Date(w.from as string).getTime()).toBe(now.getTime());
    expect(new Date(w.to as string).getTime()).toBe(local(2026, 12, 15, 23, 59).getTime() + 59_999);
  });

  it("starts This weekend on Saturday morning when asked midweek", () => {
    // 2026-12-15 is a Tuesday.
    const w = dateWindow("WEEKEND", local(2026, 12, 15));
    expect(new Date(w.from as string).getTime()).toBe(local(2026, 12, 19, 0, 0).getTime());
    expect(new Date(w.to as string).getTime()).toBe(local(2026, 12, 20, 23, 59).getTime() + 59_999);
  });

  it("starts This weekend now when it already is Saturday or Sunday", () => {
    const saturday = local(2026, 12, 19, 14, 0);
    expect(new Date(dateWindow("WEEKEND", saturday).from as string).getTime()).toBe(saturday.getTime());
    const sunday = local(2026, 12, 20, 10, 0);
    const w = dateWindow("WEEKEND", sunday);
    expect(new Date(w.from as string).getTime()).toBe(sunday.getTime());
    expect(new Date(w.to as string).getTime()).toBe(local(2026, 12, 20, 23, 59).getTime() + 59_999);
  });

  it("covers the next seven days from now", () => {
    const now = local(2026, 12, 15, 8, 0);
    const w = dateWindow("NEXT7", now);
    expect(new Date(w.to as string).getTime() - now.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("ends This month on the last day of the month", () => {
    const w = dateWindow("MONTH", local(2026, 2, 10));
    expect(new Date(w.to as string).getTime()).toBe(local(2026, 2, 28, 23, 59).getTime() + 59_999);
  });

  it("offers Today, This weekend and Next 7 days as quick chips", () => {
    expect([...QUICK_DATES]).toEqual(["TODAY", "WEEKEND", "NEXT7"]);
  });
});

describe("appliedFilterChips", () => {
  it("is empty with nothing applied", () => {
    expect(appliedFilterChips(EMPTY_FILTER_SELECTION)).toEqual([]);
  });

  it("describes audience, format and the month window with remove labels", () => {
    const chips = appliedFilterChips({
      scope: "COUNTRY",
      mode: "ONLINE_EXTERNAL",
      date: "MONTH",
      categoryId: null,
    });
    expect(chips.map((c) => c.label)).toEqual(["Country-wide", "Online", "This month"]);
    expect(chips[1].removeLabel).toBe("Remove Online filter");
  });

  it("leaves quick dates and categories to their own chips", () => {
    expect(appliedFilterChips({ ...EMPTY_FILTER_SELECTION, date: "TODAY", categoryId: "c1" })).toEqual([]);
  });
});

describe("discoverEmptyCopy", () => {
  it("names the search and offers to clear it", () => {
    const copy = discoverEmptyCopy({ query: "jazz", filtered: false });
    expect(copy.title).toBe("No events match “jazz”");
    expect(copy.showClear).toBe(true);
    expect(copy.showAllCommunities).toBe(false);
  });

  it("offers all communities when one is picked and nothing is on", () => {
    const copy = discoverEmptyCopy({ query: "", communityName: "Ethiopians in Berlin", filtered: false });
    expect(copy.title).toBe("No upcoming events in Ethiopians in Berlin");
    expect(copy.showAllCommunities).toBe(true);
    expect(copy.showClear).toBe(false);
  });

  it("asks to widen the filters when filtered", () => {
    const copy = discoverEmptyCopy({ query: "", filtered: true });
    expect(copy.showClear).toBe(true);
  });

  it("invites hosting when there is simply nothing yet", () => {
    const copy = discoverEmptyCopy({ query: "", filtered: false });
    expect(copy.title).toBe("No upcoming events yet");
    expect(copy.showClear).toBe(false);
  });
});

function item(id: string, over: Partial<EventRow> = {}, extra: Partial<EventItem> = {}): EventItem {
  return {
    event: {
      id,
      countryId: null,
      communityId: "c1",
      visibilityScope: "COMMUNITY",
      originCountryId: null,
      organizerId: "p",
      ownerUserId: null,
      businessAccountId: null,
      createdByUserId: null,
      categoryId: "cat",
      countryTopicCategoryId: null,
      title: id,
      description: "",
      eventMode: "IN_PERSON",
      startsAt: "2099-01-01T10:00:00Z",
      endsAt: null,
      timezone: "UTC",
      locationName: null,
      externalUrl: null,
      capacity: null,
      status: "PUBLISHED",
      publishedAt: null,
      cancelledAt: null,
      cancelReason: null,
      createdAt: "",
      updatedAt: "",
      coverMediaId: null,
      voiceRoomId: null,
      ...over,
    },
    category: null,
    counts: { going: 0, interested: 0, waitlisted: 0, attending: 0 },
    myRsvp: null,
    saved: false,
    canManage: false,
    soldOut: false,
    ...extra,
  };
}

describe("groupMyEvents", () => {
  const past1 = item("past-old", { startsAt: "2020-01-01T10:00:00Z" });
  const past2 = item("past-new", { startsAt: "2021-01-01T10:00:00Z" });
  const later = item("later", { startsAt: "2099-06-01T10:00:00Z" });
  const soon = item("soon", { startsAt: "2099-02-01T10:00:00Z" });

  it("groups Hosting into upcoming, drafts, cancelled and past (most recent past first)", () => {
    const draft = item("draft", { status: "DRAFT" });
    const cancelled = item("cancelled", { cancelledAt: "2026-01-01T00:00:00Z" });
    const sections = groupMyEvents([past1, later, draft, cancelled, past2, soon], "organized");
    expect(sections.map((s) => s.title)).toEqual(["Upcoming", "Drafts", "Cancelled", "Past"]);
    expect(sections[0].data.map((i) => i.event.id)).toEqual(["soon", "later"]);
    expect(sections[3].data.map((i) => i.event.id)).toEqual(["past-new", "past-old"]);
  });

  it("groups Going by RSVP and keeps cancelled events visible", () => {
    const going = item("g", {}, { myRsvp: "GOING" });
    const interested = item("i", {}, { myRsvp: "INTERESTED" });
    const wait = item("w", {}, { myRsvp: "WAITLISTED" });
    const cancelled = item("x", { cancelledAt: "2026-01-01T00:00:00Z" }, { myRsvp: "GOING" });
    const sections = groupMyEvents([cancelled, wait, interested, going, past1], "participating");
    expect(sections.map((s) => s.title)).toEqual(["Going", "Interested", "Waitlisted", "Cancelled", "Past"]);
  });

  it("treats an event that has started but not ended as upcoming", () => {
    const now = Date.now();
    const ongoing = item("ongoing", {
      startsAt: new Date(now - 60 * 60 * 1000).toISOString(),
      endsAt: new Date(now + 60 * 60 * 1000).toISOString(),
    });
    expect(groupMyEvents([ongoing], "organized").map((s) => s.title)).toEqual(["Upcoming"]);
  });
});

describe("groupSavedEvents", () => {
  it("puts ended and cancelled events below the ones still ahead", () => {
    const sections = groupSavedEvents([
      item("old", { startsAt: "2020-01-01T10:00:00Z" }),
      item("next"),
      item("off", { cancelledAt: "2026-01-01T00:00:00Z" }),
    ]);
    expect(sections.map((s) => s.title)).toEqual(["Coming up", "Ended or cancelled"]);
    expect(sections[0].data.map((i) => i.event.id)).toEqual(["next"]);
    expect(sections[1].data.map((i) => i.event.id)).toEqual(["old", "off"]);
  });

  it("returns no section for an empty list", () => {
    expect(groupSavedEvents([])).toEqual([]);
  });
});

describe("zoneNote", () => {
  it("is empty when the event's clock matches the device's", () => {
    expect(zoneNote("2027-06-01T10:00:00Z", "Europe/Berlin", "Europe/Berlin")).toBe("");
    // Same offset in winter even though the zones differ.
    expect(zoneNote("2027-01-15T10:00:00Z", "Europe/Berlin", "Europe/Paris")).toBe("");
  });

  it("names the other zone when the clocks differ", () => {
    const note = zoneNote("2027-06-01T10:00:00Z", "Africa/Addis_Ababa", "Europe/Berlin");
    expect(note).toMatch(/GMT\+3|EAT/);
  });

  it("stays quiet for an unknown zone or a bad instant", () => {
    expect(zoneNote("2027-06-01T10:00:00Z", "Nowhere/Land", "Europe/Berlin")).toBe("");
    expect(zoneNote("nope", "Europe/Berlin", "UTC")).toBe("");
  });
});
