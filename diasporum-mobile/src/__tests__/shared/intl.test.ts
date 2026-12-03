import {
  compactCount,
  firstGrapheme,
  fullTimestamp,
  graphemes,
  graphemeSlice,
  hasTallScript,
  relativeTime,
  scriptLineHeight,
  textDirection,
  userTextStyle,
} from "@/shared/utils/intl";

const AMHARIC = "እንኳን ደህና መጣችሁ! በሊድስ የሚገኙ ኢትዮጵያውያን ለመገናኘት ቅዳሜ ይሰባሰባሉ።";
const TIGRINYA = "ሰላም ኩሉኹም! ኣብ ሎንዶን ዝርከቡ ኤርትራውያን ንሰንበት ተራኺብና።";
const OROMO = "Akkam jirtu! Ji'a dhufu walgahii hawaasaa Landan keessatti qabna.";
const ARABIC = "مرحباً بالجميع! سنلتقي يوم السبت في ليدز.";

describe("graphemes", () => {
  it("keeps Ethiopic syllables, Arabic marks and emoji sequences whole", () => {
    expect(graphemes("ሰላም")).toEqual(["ሰ", "ላ", "ም"]);
    // "مرحباً" ends with alef + fathatan (a combining mark).
    expect(graphemes("باً")).toHaveLength(2);
    expect(graphemes("👩‍👩‍👧")).toHaveLength(1);
    expect(graphemes("🇪🇹🇬🇧")).toHaveLength(2);
  });

  it("firstGrapheme never returns half a character", () => {
    expect(firstGrapheme("  ብርቱካን")).toBe("ብ");
    expect(firstGrapheme("👍🏽 great")).toBe("👍🏽");
    expect(firstGrapheme("")).toBe("");
    expect(firstGrapheme(null)).toBe("");
  });

  it("graphemeSlice cuts by graphemes and adds an ellipsis", () => {
    const cut = graphemeSlice(AMHARIC, 10);
    expect(cut.endsWith("…")).toBe(true);
    // Every character in the result must be a whole grapheme of the source.
    expect(AMHARIC.startsWith(cut.slice(0, -1).trimEnd())).toBe(true);
    expect(graphemeSlice("short", 10)).toBe("short");
  });
});

describe("graphemes without Intl.Segmenter (Hermes fallback)", () => {
  it("still keeps clusters whole", () => {
    const original = (Intl as { Segmenter?: unknown }).Segmenter;
    delete (Intl as { Segmenter?: unknown }).Segmenter;
    try {
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const m = require("@/shared/utils/intl") as typeof import("@/shared/utils/intl");
        expect(m.graphemes("ሰላም")).toEqual(["ሰ", "ላ", "ም"]);
        expect(m.graphemes("باً")).toHaveLength(2);
        expect(m.graphemes("👩‍👩‍👧")).toHaveLength(1);
        expect(m.graphemes("🇪🇹🇬🇧")).toHaveLength(2);
        expect(m.firstGrapheme("👍🏽 great")).toBe("👍🏽");
      });
    } finally {
      (Intl as { Segmenter?: unknown }).Segmenter = original;
    }
  });
});

describe("script and direction", () => {
  it("detects tall scripts for Amharic, Tigrinya and Arabic only", () => {
    expect(hasTallScript(AMHARIC)).toBe(true);
    expect(hasTallScript(TIGRINYA)).toBe(true);
    expect(hasTallScript(ARABIC)).toBe(true);
    expect(hasTallScript(OROMO)).toBe(false);
    expect(scriptLineHeight(AMHARIC, 22)).toBe(24);
    expect(scriptLineHeight(OROMO, 22)).toBe(22);
  });

  it("resolves paragraph direction from the first strong character", () => {
    expect(textDirection(ARABIC)).toBe("rtl");
    expect(textDirection(`123 ${ARABIC}`)).toBe("rtl");
    expect(textDirection(`Hello ${ARABIC}`)).toBe("ltr");
    expect(textDirection(AMHARIC)).toBe("ltr");
    expect(userTextStyle(ARABIC, 22)).toMatchObject({
      writingDirection: "rtl",
      textAlign: "right",
      lineHeight: 24,
    });
  });
});

describe("numbers and dates", () => {
  it("hides zero counts and compacts large ones", () => {
    expect(compactCount(0)).toBe("");
    expect(compactCount(-3)).toBe("");
    expect(compactCount(999)).toBe("999");
    expect(compactCount(1200)).toMatch(/1[.,]2\s?K/i);
  });

  it("formats compact relative times", () => {
    const now = Date.parse("2026-11-19T12:00:00Z");
    expect(relativeTime("2026-11-19T11:59:30Z", now)).toBe("now");
    expect(relativeTime("2026-11-19T11:55:00Z", now)).toMatch(/^5\s?m/);
    expect(relativeTime("2026-11-19T10:00:00Z", now)).toMatch(/^2\s?h/);
    expect(relativeTime("2026-11-17T12:00:00Z", now)).toMatch(/^2\s?d/);
    expect(relativeTime("not a date", now)).toBe("");
  });

  it("formats a full timestamp with time and date", () => {
    expect(fullTimestamp("2026-11-19T14:32:00Z")).toContain("·");
    expect(fullTimestamp(null)).toBe("");
  });
});
