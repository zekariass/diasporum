/**
 * Home-country data helpers: greeting lookup, home local time, and the
 * next fixed-date holiday that powers the back-home strip.
 */

import {
  greetingForCountry,
  homeLocalTime,
  nextHoliday,
  upcomingHolidayLabel,
} from "@/features/feed/utils/home-country";

describe("greetingForCountry", () => {
  it("returns a greeting for mapped countries, null for unmapped", () => {
    expect(greetingForCountry("ET")).toBeTruthy();
    expect(greetingForCountry("et")).toBeTruthy(); // case-insensitive
    expect(greetingForCountry("NG")).toBe("How far");
    expect(greetingForCountry("XX")).toBeNull();
    expect(greetingForCountry(null)).toBeNull();
    expect(greetingForCountry(undefined)).toBeNull();
  });
});

describe("homeLocalTime", () => {
  it("formats the origin country's wall-clock time", () => {
    const t = homeLocalTime("ET", new Date("2025-06-15T12:00:00Z"));
    expect(t).toMatch(/\d{1,2}:\d{2}/);
    // No mapping → no time
    expect(homeLocalTime("XX", new Date())).toBeNull();
    expect(homeLocalTime(null, new Date())).toBeNull();
  });

  it("includes seconds when asked", () => {
    const t = homeLocalTime("ET", new Date("2025-06-15T12:00:00Z"), {
      withSeconds: true,
    });
    expect(t).toMatch(/\d{1,2}:\d{2}:\d{2}/);
  });

  it("falls back to the baked UTC offset when Intl.timeZone throws", () => {
    const spy = jest
      .spyOn(Intl, "DateTimeFormat")
      .mockImplementation(() => {
        throw new RangeError("unsupported timeZone");
      });
    try {
      // ET = Africa/Addis_Ababa = UTC+3, no DST — always exact
      const t = homeLocalTime("ET", new Date("2025-06-15T12:00:00Z"), {
        withSeconds: true,
      });
      expect(t).toBe("15:00:00");
      expect(homeLocalTime("GH", new Date("2025-06-15T12:00:00Z"))).toBe("12:00");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("nextHoliday", () => {
  it("picks the next fixed-date holiday", () => {
    // Dec 25 → Genna (Jan 7) is next
    const h = nextHoliday("ET", new Date("2025-12-25T10:00:00"));
    expect(h?.name).toBe("Genna (Christmas)");
    expect(h?.daysAway).toBe(13);
  });

  it("rolls into the next year after all dates pass", () => {
    const h = nextHoliday("GH", new Date("2025-12-31T10:00:00"));
    expect(h?.name).toBe("Independence Day");
    expect(h?.daysAway).toBe(65); // Mar 6, 2026
  });

  it("returns null for unmapped countries", () => {
    expect(nextHoliday("XX", new Date())).toBeNull();
  });
});

describe("upcomingHolidayLabel", () => {
  it("labels today/tomorrow/N days within the window", () => {
    expect(upcomingHolidayLabel("ET", new Date("2025-01-07T10:00:00"))).toBe(
      "Genna (Christmas) today",
    );
    expect(upcomingHolidayLabel("ET", new Date("2025-01-06T10:00:00"))).toBe(
      "Genna (Christmas) tomorrow",
    );
    expect(upcomingHolidayLabel("ET", new Date("2025-01-02T10:00:00"))).toBe(
      "Genna (Christmas) in 5 days",
    );
  });

  it("hides holidays outside the 45-day window", () => {
    // May 15 → next ET holiday is Meskel Sep 27 (~135 days out)
    expect(upcomingHolidayLabel("ET", new Date("2025-05-15T10:00:00"))).toBeNull();
  });
});
