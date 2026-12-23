import {
  currentLanguage,
  isRTLLanguage,
  resolveLanguage,
  setLanguage,
  t,
} from "@/core/i18n";

describe("i18n", () => {
  afterEach(() => setLanguage("en"));

  it("looks strings up by key and fills placeholders", () => {
    expect(t("tabs.inbox")).toBe("Inbox");
    expect(t("feed.from", { name: "Habesha UK" })).toBe("From Habesha UK");
    // Unknown placeholders stay visible rather than vanishing.
    expect(t("feed.from")).toBe("From {name}");
  });

  it("picks the first device language it has, else English", () => {
    expect(resolveLanguage(["am-ET", "en-GB"], ["en", "am"])).toBe("am");
    expect(resolveLanguage(["ti_ER"], ["en"])).toBe("en");
    expect(resolveLanguage([null, undefined], ["en"])).toBe("en");
  });

  it("falls back to English for a language without a catalogue", () => {
    setLanguage("ar");
    expect(currentLanguage()).toBe("en");
    expect(t("common.cancel")).toBe("Cancel");
  });

  it("knows which languages are written right to left", () => {
    expect(isRTLLanguage("ar")).toBe(true);
    expect(isRTLLanguage("am")).toBe(false);
    // English UI never mirrors.
    expect(isRTLLanguage()).toBe(false);
  });
});
