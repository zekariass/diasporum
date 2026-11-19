import {
  durationUnitLabel,
  endOfLocalDayIso,
  formatBudget,
  formatDuration,
  formatKm,
  formatMoney,
  formatServiceDate,
  humanizeEnum,
  parseServiceDate,
  statusLabel,
  statusToneKey,
  timeAgo,
  toLocalDateOnly,
} from "@/features/services/utils/service-format";

describe("service status labels", () => {
  it("maps backend enums to friendly labels", () => {
    expect(statusLabel("OPEN")).toBe("Open");
    expect(statusLabel("SENT")).toBe("Sent");
    expect(statusLabel("COMPLETION_SUBMITTED")).toBe("Awaiting confirmation");
    expect(statusLabel("SUBMITTED")).toBe("In review");
    expect(statusLabel("REJECTED")).toBe("Changes needed");
    expect(statusLabel("IN_PROGRESS")).toBe("In progress");
    expect(statusLabel("INTEREST")).toBe("Interested");
  });

  it("humanizes unknown enums and tolerates empty input", () => {
    expect(statusLabel("SOMETHING_NEW")).toBe("Something new");
    expect(humanizeEnum("A_B-C")).toBe("A b c");
    expect(statusLabel(null)).toBe("");
  });

  it("assigns semantic tones", () => {
    expect(statusToneKey("OPEN")).toBe("success");
    expect(statusToneKey("SENT")).toBe("info");
    expect(statusToneKey("DRAFT")).toBe("warning");
    expect(statusToneKey("REJECTED")).toBe("error");
    expect(statusToneKey("CLOSED")).toBe("neutral");
    expect(statusToneKey("UNKNOWN")).toBe("primary");
    expect(statusToneKey(undefined)).toBe("neutral");
  });
});

describe("service money formatting", () => {
  it("formats currency amounts and drops decimals for whole amounts", () => {
    expect(formatMoney(1250, "USD", "en-US")).toBe("$1,250");
    expect(formatMoney(49.5, "usd", "en-US")).toBe("$49.50");
    expect(formatMoney(10, null, "en-US")).toBe("10");
    expect(formatMoney(null, "USD")).toBe("—");
    expect(formatMoney(Number.NaN, "USD")).toBe("—");
  });

  it("formats budget ranges", () => {
    expect(formatBudget(50, 200, "USD", "en-US")).toBe("$50 – $200");
    expect(formatBudget(100, 100, "USD", "en-US")).toBe("$100");
    expect(formatBudget(50, null, "USD", "en-US")).toBe("From $50");
    expect(formatBudget(null, 200, "USD", "en-US")).toBe("Up to $200");
    expect(formatBudget(null, null, "USD")).toBeNull();
  });
});

describe("service date formatting", () => {
  it("parses date-only values as local dates", () => {
    const date = parseServiceDate("2026-03-12");
    expect(date?.getFullYear()).toBe(2026);
    expect(date?.getMonth()).toBe(2);
    expect(date?.getDate()).toBe(12);
    expect(parseServiceDate("not a date")).toBeNull();
    expect(parseServiceDate(null)).toBeNull();
  });

  it("formats readable dates and leaves bad input untouched", () => {
    expect(formatServiceDate("2026-03-12", "en-GB")).toBe("12 Mar 2026");
    expect(formatServiceDate("garbage")).toBe("garbage");
    expect(formatServiceDate(null)).toBe("");
  });

  it("describes relative time", () => {
    const now = Date.parse("2026-03-12T12:00:00Z");
    expect(timeAgo("2026-03-12T11:59:30Z", now)).toBe("just now");
    expect(timeAgo("2026-03-12T11:30:00Z", now)).toBe("30 min ago");
    expect(timeAgo("2026-03-12T09:00:00Z", now)).toBe("3 h ago");
    expect(timeAgo("2026-03-10T12:00:00Z", now)).toBe("2 d ago");
    expect(timeAgo(null, now)).toBe("");
  });

  it("round-trips picker dates through end-of-day instants", () => {
    const iso = endOfLocalDayIso("2026-12-01");
    const parsed = new Date(iso);
    expect(parsed.getHours()).toBe(23);
    expect(parsed.getMinutes()).toBe(59);
    expect(toLocalDateOnly(iso)).toBe("2026-12-01");
    expect(endOfLocalDayIso("bad")).toBe("bad");
    expect(toLocalDateOnly("")).toBe("");
  });
});

describe("service duration and distance formatting", () => {
  it("formats durations with singular/plural units", () => {
    expect(formatDuration(1, "HOUR")).toBe("1 hour");
    expect(formatDuration(3, "DAY")).toBe("3 days");
    expect(formatDuration(null, "DAY")).toBeNull();
    expect(durationUnitLabel("WEEK")).toBe("Weeks");
  });

  it("formats kilometres", () => {
    expect(formatKm(25)).toBe("25 km");
    expect(formatKm(2.46)).toBe("2.5 km");
    expect(formatKm(null)).toBeNull();
  });
});
