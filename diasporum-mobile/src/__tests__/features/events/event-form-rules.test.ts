/**
 * Create / edit event form rules: per-field friendly validation, the audience
 * wording shown in the review step, and the participants paging helper.
 */
import {
  firstErrorSection,
  initialFormState,
  validateEventForm,
  validateEventFormFields,
  coverFailureMessage,
  CoverUploadError,
} from "@/features/events/components/event-form";
import type { EventFormState } from "@/features/events/components/event-form";
import { visibilitySummary } from "@/features/events/utils/event-form-copy";
import { participantsHasMore, participantTotal } from "@/features/events/utils/participants";
import { ApiError } from "@/core/api/api-error";

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-image-picker", () => ({}));
jest.mock("@/core/session/session-provider", () => ({ useSession: () => ({ apiClient: {}, session: null }) }));
jest.mock("@react-native-community/datetimepicker", () => ({}), { virtual: true });

const valid = (over: Partial<EventFormState> = {}): EventFormState => ({
  ...initialFormState(),
  title: "Coffee night",
  description: "Come and meet.",
  categoryId: "cat-1",
  startDate: "2030-05-01",
  startTime: "18:00",
  timezone: "Europe/Berlin",
  locationName: "Café Selam",
  ...over,
});

describe("public website listing", () => {
  it("is off by default, so nothing becomes public by accident", () => {
    expect(initialFormState().publicListing).toBe(false);
  });
});

describe("event form validation", () => {
  it("accepts a complete in-person event", () => {
    expect(validateEventFormFields(valid())).toEqual({});
    expect(validateEventForm(valid())).toBeNull();
  });

  it("reports every missing field in plain words, each on its own field", () => {
    const errors = validateEventFormFields(initialFormState());
    expect(errors).toMatchObject({
      title: "Enter a title.",
      description: "Enter a description.",
      category: "Pick a category.",
      startDate: "Choose a start date.",
      startTime: "Choose a start time.",
      location: "Enter a location for an in-person event.",
    });
    // The first message, top to bottom, is what the summary line shows.
    expect(validateEventForm(initialFormState())).toBe("Enter a title.");
  });

  it("requires the end to be after the start", () => {
    const errors = validateEventFormFields(
      valid({ hasEnd: true, endDate: "2030-05-01", endTime: "17:00" }),
    );
    expect(errors.endTime).toBe("The end must be after the start.");
    expect(
      validateEventFormFields(valid({ hasEnd: true, endDate: "2030-05-01", endTime: "20:00" })),
    ).toEqual({});
  });

  it("asks for an end date and time when an end is switched on", () => {
    const errors = validateEventFormFields(valid({ hasEnd: true }));
    expect(errors.endDate).toBe("Choose an end date.");
    expect(errors.endTime).toBe("Choose an end time.");
  });

  it("checks the link of an online event", () => {
    const online = valid({ eventMode: "ONLINE_EXTERNAL", locationName: "" });
    expect(validateEventFormFields(online).link).toBe("Enter the online event link.");
    expect(validateEventFormFields({ ...online, externalUrl: "zoom.us/j/1" }).link).toBe(
      "The event link must start with http:// or https://.",
    );
    expect(validateEventFormFields({ ...online, externalUrl: "https://zoom.us/j/1" })).toEqual({});
  });

  it("validates capacity and the chosen communities", () => {
    expect(validateEventFormFields(valid({ capacity: "0" })).capacity).toBeTruthy();
    expect(validateEventFormFields(valid({ capacity: "12.5" })).capacity).toBeTruthy();
    expect(validateEventFormFields(valid({ capacity: "150" }))).toEqual({});
    expect(
      validateEventFormFields(valid({ visibilityScope: "SELECTED_COMMUNITIES", communityIds: [] })).audience,
    ).toBe("Pick at least one community.");
  });

  it("points at the section holding the first problem", () => {
    expect(firstErrorSection(validateEventFormFields(initialFormState()))).toBe("basics");
    expect(firstErrorSection(validateEventFormFields(valid({ locationName: "" })))).toBe("where");
    expect(firstErrorSection({})).toBeNull();
  });
});

describe("cover upload messages", () => {
  it("explains a dropped connection and offers a way forward", () => {
    const msg = coverFailureMessage(new ApiError({ code: "NETWORK_ERROR" }));
    expect(msg).toMatch(/connection/i);
    expect(msg).toMatch(/try again/i);
  });

  it("passes on a message written for the user and falls back to a generic one", () => {
    expect(coverFailureMessage(new CoverUploadError("That image is too large."))).toBe("That image is too large.");
    expect(coverFailureMessage(new Error("boom"))).toMatch(/couldn't upload the cover/i);
  });

  it("never leaks raw errors", () => {
    expect(coverFailureMessage(new Error("PUT https://r2.example/secret?sig=abc failed"))).not.toMatch(/secret|sig=/);
  });
});

describe("audience wording", () => {
  it("says who can see the event for every scope", () => {
    expect(visibilitySummary("COMMUNITY", "Eritreans in Leeds")).toBe("Members of Eritreans in Leeds only");
    expect(visibilitySummary("ORIGIN", "Eritreans in Leeds")).toMatch(/same origin country as Eritreans in Leeds/);
    expect(visibilitySummary("COUNTRY", "Eritreans in Leeds")).toMatch(/same country as Eritreans in Leeds/);
    expect(visibilitySummary("SELECTED_COMMUNITIES", "A", 3)).toMatch(/3 communities/);
    expect(visibilitySummary("COMMUNITY", null)).toMatch(/organising community/);
  });
});

describe("participants paging", () => {
  const counts = { going: 21, interested: 5, waitlisted: 2, attending: 21 };

  it("totals the people for a filter", () => {
    expect(participantTotal("GOING", counts)).toBe(21);
    expect(participantTotal("INTERESTED", counts)).toBe(5);
    expect(participantTotal("WAITLISTED", counts)).toBe(2);
    expect(participantTotal("ALL", counts)).toBe(28);
  });

  it("keeps offering more after a short page (blocked people are dropped after paging)", () => {
    // Page 0 returned 18 of 20 because two people were filtered out, but 21 are going.
    expect(participantsHasMore(18, 0, 20, "GOING", counts)).toBe(true);
    expect(participantsHasMore(1, 1, 20, "GOING", counts)).toBe(false);
    expect(participantsHasMore(20, 1, 20, "GOING", counts)).toBe(true);
    expect(participantsHasMore(0, 0, 20, "WAITLISTED", counts)).toBe(false);
    expect(participantsHasMore(5, 0, 20, "ALL", null)).toBe(false);
  });
});
