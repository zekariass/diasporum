import * as SecureStore from "expo-secure-store";

import {
  APP_LANGUAGES,
  currentLanguage,
  isRTLLanguage,
  nativeLanguageName,
  resolveAppLanguage,
  resolveLanguage,
  setLanguage,
  subscribeLanguage,
  t,
  tParts,
} from "@/core/i18n";
import { am } from "@/core/i18n/am";
import { en, type PartialCatalogue } from "@/core/i18n/en";
import {
  isLanguagePreference,
  loadLanguagePreference,
  saveLanguagePreference,
} from "@/core/i18n/language-preference";
import { so } from "@/core/i18n/so";
import { ti } from "@/core/i18n/ti";

jest.mock("expo-secure-store", () => {
  const store = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
  };
});

/** Every "a.b" path to a string in a catalogue. */
function leaves(node: object, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === "string") out.set(`${prefix}${key}`, value);
    else leaves(value as object, `${prefix}${key}.`).forEach((v, k) => out.set(k, v));
  }
  return out;
}
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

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

  it("offers Amharic, Tigrinya and Somali besides English, none of them right to left", () => {
    expect(APP_LANGUAGES.map((l) => l.code)).toEqual(["en", "am", "ti", "so"]);
    expect(nativeLanguageName("am")).toBe("አማርኛ");
    expect(APP_LANGUAGES.some((l) => isRTLLanguage(l.code))).toBe(false);
  });
});

describe("interface language", () => {
  afterEach(() => setLanguage("en"));

  it("follows the device locale when the setting is System default", () => {
    expect(resolveAppLanguage("system", ["am-ET", "en-GB"])).toBe("am");
    expect(resolveAppLanguage("system", ["so_SO"])).toBe("so");
    expect(resolveAppLanguage("system", ["ti-ER"])).toBe("ti");
    // Languages we don't offer are skipped in the phone's order of preference.
    expect(resolveAppLanguage("system", ["fr-FR", "am-ET"])).toBe("am");
    expect(resolveAppLanguage("system", ["fr-FR", "en-US"])).toBe("en");
    expect(resolveAppLanguage("system", [])).toBe("en");
  });

  it("uses the App language override over the device locale", () => {
    expect(resolveAppLanguage("ti", ["am-ET"])).toBe("ti");
    expect(resolveAppLanguage("en", ["am-ET"])).toBe("en");
    expect(resolveAppLanguage("so", ["en-GB"])).toBe("so");
  });

  it("ignores an override for a language that is no longer offered", () => {
    expect(resolveAppLanguage("fr", ["am-ET"])).toBe("am");
    expect(resolveAppLanguage("fr", ["de-DE"])).toBe("en");
    expect(resolveAppLanguage(null, ["so"])).toBe("so");
  });

  it("starts in the device language when the phone is set to one we translate", () => {
    jest.isolateModules(() => {
      jest.doMock("expo-localization", () => ({
        getLocales: () => [{ languageCode: "am", languageTag: "am-ET" }],
      }));
      const i18n = jest.requireActual<typeof import("@/core/i18n")>("@/core/i18n");
      expect(i18n.currentLanguage()).toBe("am");
      expect(i18n.t("tabs.home")).toBe("መነሻ");
    });
    jest.dontMock("expo-localization");
  });

  it("translates, and falls back to English for keys a catalogue doesn't have yet", () => {
    setLanguage("am");
    expect(t("tabs.home")).toBe("መነሻ");
    expect(t("home.attending", { count: 12 })).toBe("12 ይገኛሉ");
    // The report sheet isn't translated yet.
    expect(am.report).toBeUndefined();
    expect(t("report.send")).toBe("Send report");

    setLanguage("so");
    expect(t("common.cancel")).toBe("Jooji");
    expect(t("search.title")).toBe("Search");
  });

  it("tells subscribers when the language changes, and only then", () => {
    const listener = jest.fn();
    const unsubscribe = subscribeLanguage(listener);
    setLanguage("ti");
    setLanguage("ti");
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    setLanguage("en");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("places styled parts where each language's sentence puts them", () => {
    const parts = { terms: { b: "terms" }, privacy: { b: "privacy" } };
    expect(tParts("auth.legal", parts)).toEqual([
      "By continuing you agree to our ",
      parts.terms,
      " and ",
      parts.privacy,
      ".",
    ]);
    setLanguage("am");
    expect(tParts("auth.legal", parts)).toEqual(["በመቀጠልዎ በ", parts.terms, " እና በ", parts.privacy, " ተስማምተዋል።"]);
  });
});

describe.each([
  ["am", am],
  ["ti", ti],
  ["so", so],
] as [string, PartialCatalogue][])("%s catalogue", (_code, catalogue) => {
  const english = leaves(en);
  const translated = leaves(catalogue);

  it("only has keys English has, with the same placeholders", () => {
    for (const [key, text] of translated) {
      expect(english.has(key)).toBe(true);
      expect([key, placeholders(text)]).toEqual([key, placeholders(english.get(key)!)]);
      expect(text.trim()).not.toBe("");
    }
  });

  it("covers common and every area moved to keys in this change", () => {
    const areas = ["common", "tabs", "auth", "onboarding", "home", "settings", "premium", "transfer", "groups"];
    for (const [key] of english) {
      if (areas.includes(key.split(".")[0])) expect([key, translated.has(key)]).toEqual([key, true]);
    }
  });
});

describe("App language preference storage", () => {
  it("keeps the choice on the device and reads it back", async () => {
    expect(await loadLanguagePreference()).toBe("system");
    await saveLanguagePreference("ti");
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith("dsp_app_language", "ti");
    expect(await loadLanguagePreference()).toBe("ti");
  });

  it("treats anything unexpected as System default", async () => {
    await saveLanguagePreference("klingon");
    expect(await loadLanguagePreference()).toBe("system");
    jest.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(new Error("keychain locked"));
    expect(await loadLanguagePreference()).toBe("system");
    expect(isLanguagePreference("system")).toBe(true);
    expect(isLanguagePreference("so")).toBe(true);
    expect(isLanguagePreference("fr")).toBe(false);
  });
});
