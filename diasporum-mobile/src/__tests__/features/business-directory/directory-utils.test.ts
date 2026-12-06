import { ApiError } from "@/core/api/api-error";
import {
  EMPTY_DISCOVERY,
  activeFilterCount,
  toDiscoveryFilters,
} from "@/features/business-directory/utils/directory-discovery";
import {
  DirectoryUserError,
  directoryErrorMessage,
} from "@/features/business-directory/utils/directory-errors";
import {
  cardOpenStatus,
  formatClock,
  branchStatus,
  formatDistance,
  statusLabel,
  telUrl,
} from "@/features/business-directory/utils/directory-format";
import {
  businessFieldErrors,
  coordinateErrors,
  normalizeTime,
  parseDecimal,
  validTimezone,
  websiteError,
} from "@/features/business-directory/utils/directory-validation";

jest.mock("@/global.css", () => ({}));

describe("directory validation", () => {
  it("parses signed and comma decimals", () => {
    expect(parseDecimal("-33,8688")).toBe(-33.8688);
    expect(parseDecimal("−70.5")).toBe(-70.5);
    expect(parseDecimal("  ")).toBeNull();
    expect(Number.isNaN(parseDecimal("12a") as number)).toBe(true);
  });

  it("requires coordinates as an in-range pair", () => {
    expect(coordinateErrors("", "")).toEqual({});
    expect(coordinateErrors("10", "").longitude).toBeTruthy();
    expect(coordinateErrors("-91", "0").latitude).toBeTruthy();
    expect(coordinateErrors("-33.9", "-181").longitude).toBeTruthy();
    expect(coordinateErrors("-33.9", "-70.6")).toEqual({});
  });

  it("normalizes typed times", () => {
    expect(normalizeTime("9")).toBe("09:00");
    expect(normalizeTime("930")).toBe("09:30");
    expect(normalizeTime("9:05")).toBe("09:05");
    expect(normalizeTime("25:00")).toBe("25:00");
  });

  it("accepts IANA zones and rejects nonsense", () => {
    expect(validTimezone("Europe/Berlin")).toBe(true);
    expect(validTimezone("UTC")).toBe(true);
    expect(validTimezone("")).toBe(false);
    expect(validTimezone("Mars/Olympus")).toBe(false);
  });

  it("mirrors the backend profile rules", () => {
    const base = {
      name: "Cafe",
      description: "Coffee",
      categoryId: "c1",
      phone: "",
      email: "",
      websiteUrl: "",
      visibilityScope: "COUNTRY" as const,
      communityId: null,
      selectedCommunityIds: [],
      businessAccountId: null,
    };
    expect(businessFieldErrors(base)).toEqual({});
    expect(businessFieldErrors({ ...base, name: "x".repeat(181) }).name).toBeTruthy();
    expect(businessFieldErrors({ ...base, description: "x".repeat(8001) }).description).toBeTruthy();
    expect(businessFieldErrors({ ...base, phone: "+49 (30) 123-4567" }).phone).toBeUndefined();
    expect(businessFieldErrors({ ...base, phone: "abc" }).phone).toBeTruthy();
    expect(businessFieldErrors({ ...base, email: "a@b" }).email).toBeTruthy();
    expect(websiteError("ftp://example.com")).toContain("http");
    expect(websiteError("https://example.com/path?q=1")).toBeNull();
    // The current selection is prefilled on edit, so an empty one is always invalid.
    expect(
      businessFieldErrors({ ...base, visibilityScope: "SELECTED_COMMUNITIES" }).selectedCommunityIds,
    ).toBeTruthy();
    expect(
      businessFieldErrors({
        ...base,
        visibilityScope: "SELECTED_COMMUNITIES",
        selectedCommunityIds: ["community-1"],
      }).selectedCommunityIds,
    ).toBeUndefined();
  });
});

describe("directory discovery filters", () => {
  it("never sends distance sorting or a radius without an origin", () => {
    const filters = toDiscoveryFilters(
      { ...EMPTY_DISCOVERY, sort: "distance", radiusKm: 25 },
      { countryId: "country-1" },
    );
    expect(filters.sort).toBe("relevant");
    expect(filters.radiusMeters).toBeUndefined();
    expect(filters.latitude).toBeUndefined();
  });

  it("maps origin, radius and community", () => {
    const state = {
      ...EMPTY_DISCOVERY,
      sort: "distance" as const,
      origin: { latitude: -1.28, longitude: 36.82, source: "device" as const },
      radiusKm: 100,
      communityOnly: true,
      city: " Nairobi ",
    };
    expect(toDiscoveryFilters(state, { activeCommunityId: "community-1", search: " tea " })).toEqual(
      expect.objectContaining({
        latitude: -1.28,
        longitude: 36.82,
        radiusMeters: 100000,
        sort: "distance",
        communityId: "community-1",
        city: "Nairobi",
        search: "tea",
      }),
    );
    expect(activeFilterCount(state)).toBe(3);
  });

  it("maps trust, status, type and rating filters", () => {
    const state = {
      ...EMPTY_DISCOVERY,
      verifiedOnly: true,
      sponsoredOnly: true,
      minRating: 4.5,
      openNow: false,
    };
    expect(toDiscoveryFilters(state, { countryId: "country-1" })).toEqual(
      expect.objectContaining({
        verifiedOnly: true,
        sponsoredOnly: true,
        minRating: 4.5,
        openNow: false,
      }),
    );
    expect(activeFilterCount(state)).toBe(4);
    expect(
      toDiscoveryFilters({ ...EMPTY_DISCOVERY, openNow: true }, {}).openNow,
    ).toBe(true);
  });
});

describe("card open status", () => {
  it("formats open, closed and upcoming-day labels", () => {
    expect(
      cardOpenStatus({ openNow: true, openStatusTime: "22:00", openStatusDay: 0, openStatusWeekday: "Monday" }),
    ).toEqual({ open: true, label: "Open now · Closes 10:00 PM" });
    expect(
      cardOpenStatus({ openNow: false, openStatusTime: "09:00", openStatusDay: 0, openStatusWeekday: "Monday" }),
    ).toEqual({ open: false, label: "Closed now · Opens 9:00 AM" });
    expect(
      cardOpenStatus({ openNow: false, openStatusTime: "08:30", openStatusDay: 1, openStatusWeekday: "Tuesday" }),
    ).toEqual({ open: false, label: "Closed now · Opens tomorrow 8:30 AM" });
    expect(
      cardOpenStatus({ openNow: false, openStatusTime: "08:30", openStatusDay: 3, openStatusWeekday: "Thursday" }),
    ).toEqual({ open: false, label: "Closed now · Opens Thursday 8:30 AM" });
    expect(
      cardOpenStatus({ openNow: null, openStatusTime: null, openStatusDay: null, openStatusWeekday: null }),
    ).toBeNull();
  });

  it("formats 24-hour times as 12-hour clocks", () => {
    expect(formatClock("00:00")).toBe("12:00 AM");
    expect(formatClock("13:30")).toBe("1:30 PM");
    expect(formatClock("12:00")).toBe("12:00 PM");
    expect(formatClock(null)).toBeNull();
  });
});

describe("directory copy", () => {
  it("maps backend codes to friendly text", () => {
    const error = new ApiError({ code: "FORBIDDEN", httpStatus: 403, backendCode: "NOT_BUSINESS_MANAGER" });
    expect(directoryErrorMessage(error, "fallback")).toBe("Only people who manage this business can do that.");
    const unknown = new ApiError({ code: "SERVER_ERROR", httpStatus: 500, backendCode: "SOMETHING_NEW" });
    expect(directoryErrorMessage(unknown, "fallback")).toBe(unknown.userMessage);
    expect(directoryErrorMessage(new DirectoryUserError("Friendly"), "fallback")).toBe("Friendly");
    expect(directoryErrorMessage(new TypeError("Network request failed"), "fallback")).toBe("fallback");
  });

  it("formats statuses and distances", () => {
    expect(statusLabel("PENDING")).toBe("Verification pending");
    expect(statusLabel("SOMETHING_ELSE")).toBe("Something else");
    expect(formatDistance(420)).toBe("420 m away");
    expect(formatDistance(2400)).toBe("2.4 km away");
    expect(formatDistance(null)).toBeNull();
  });

  it("works out whether a branch is open, including overnight hours", () => {
    // Monday 2026-11-16 22:30 UTC
    const monday = new Date("2026-11-16T22:30:00Z");
    const hours = [
      { dayOfWeek: 1, openTime: "18:00:00", closeTime: "02:00:00", closed: false },
      { dayOfWeek: 2, openTime: "09:00:00", closeTime: "17:00:00", closed: false },
    ];
    expect(branchStatus({ hours, timezone: "UTC" }, monday)?.open).toBe(true);
    // Tuesday 01:00 UTC: still inside Monday's overnight period.
    expect(branchStatus({ hours, timezone: "UTC" }, new Date("2026-11-17T01:00:00Z"))?.open).toBe(true);
    // Tuesday 08:00 UTC: closed until 09:00 — the status previews the next opening.
    expect(branchStatus({ hours, timezone: "UTC" }, new Date("2026-11-17T08:00:00Z"))).toMatchObject({
      open: false,
      time: "09:00",
      dayOffset: 0,
    });
    expect(branchStatus({ hours: [], timezone: "UTC" }, monday)).toBeNull();
  });

  it("gives friendly copy for the limits and time-zone rules", () => {
    const code = (backendCode: string) =>
      directoryErrorMessage(new ApiError({ code: "CONFLICT", httpStatus: 409, backendCode }), "fallback");
    expect(code("BUSINESS_MEDIA_LIMIT")).toMatch(/30 photos/);
    expect(code("BRANCH_LIMIT_REACHED")).toMatch(/50 active branches/);
    expect(code("INVALID_TIMEZONE")).toMatch(/Europe\/Berlin/);
    expect(code("INVALID_MIN_RATING")).toMatch(/minimum rating/);
    expect(code("REPORT_DUPLICATE")).toMatch(/already reported/);
    expect(code("BUSINESS_MANAGER_CANNOT_REVIEW")).toMatch(/can't review/);
  });

  it("dials only the dialable characters of a phone number", () => {
    expect(telUrl("+49 30 123-4567")).toBe("tel:+49301234567");
    expect(telUrl(" (0113) 496 0123 ")).toBe("tel:01134960123");
  });

  it("rejects fixed-offset time zones the backend no longer stores", () => {
    expect(validTimezone("+05:00")).toBe(false);
    expect(validTimezone("-0330")).toBe(false);
    expect(validTimezone("Europe/Berlin")).toBe(true);
  });
});
