import {
  emptyCreativeForm,
  formFromCreative,
  isHttpsUrl,
  placeableFormats,
  toCreativeInput,
  validateCreativeForm,
  type CreativeFormState,
} from "@/features/ads/utils/creative-form";
import type { CreativeView, PlacementView } from "@/features/ads/types/advertiser-types";

const form = (over: Partial<CreativeFormState> = {}): CreativeFormState => ({
  ...emptyCreativeForm(),
  name: "Card A",
  headline: "Fresh injera daily",
  ...over,
});

describe("validateCreativeForm", () => {
  it("accepts a minimal sponsored post", () => {
    expect(validateCreativeForm(form())).toEqual({});
  });

  it("requires a headline for sponsored posts but not promoted listings", () => {
    expect(validateCreativeForm(form({ headline: "" })).headline).toBeDefined();
    expect(
      validateCreativeForm(
        form({ headline: "", creativeType: "PROMOTED_CONTENT", sourceType: "SHOP_PRODUCT", sourceId: "j1" }),
      ),
    ).toEqual({});
  });

  it("requires a listing for promoted content", () => {
    expect(validateCreativeForm(form({ creativeType: "PROMOTED_CONTENT" })).sourceId).toBeDefined();
  });

  it("validates the optional creative language code", () => {
    expect(validateCreativeForm(form({ languageCode: "english" })).languageCode).toBeDefined();
    expect(validateCreativeForm(form({ languageCode: "am-ET" }))).toEqual({});
  });

  it("requires an https link when a sponsored post has a button", () => {
    expect(validateCreativeForm(form({ callToActionCode: "LEARN_MORE" })).callToActionUrl).toMatch(
      /link/,
    );
    expect(
      validateCreativeForm(form({ callToActionUrl: "http://example.com" })).callToActionUrl,
    ).toBeDefined();
    expect(
      validateCreativeForm(
        form({ callToActionCode: "LEARN_MORE", callToActionUrl: "https://example.com/offer" }),
      ),
    ).toEqual({});
  });

  it("enforces the media each format needs", () => {
    expect(validateCreativeForm(form({ format: "BANNER" })).assets).toMatch(/main image/);
    expect(validateCreativeForm(form({ format: "VIDEO" })).assets).toMatch(/video/);
    expect(
      validateCreativeForm(
        form({ format: "CAROUSEL", assets: [{ mediaId: "m1", role: "CAROUSEL_IMAGE" }] }),
      ).assets,
    ).toMatch(/two/);
    expect(
      validateCreativeForm(
        form({
          format: "BANNER",
          creativeType: "PROMOTED_CONTENT",
          sourceType: "SHOP_PRODUCT",
          sourceId: "j1",
        }),
      ).assets,
    ).toBeUndefined();
  });
});

describe("toCreativeInput", () => {
  it("trims, nulls blanks, and drops assets that don't fit the format", () => {
    const input = toCreativeInput(
      form({
        headline: "  Hi  ",
        primaryText: " ",
        assets: [
          { mediaId: "img", role: "PRIMARY_IMAGE", previewUri: "file://x" },
          { mediaId: "car", role: "CAROUSEL_IMAGE" },
          { mediaId: "logo", role: "LOGO" },
        ],
      }),
    );
    expect(input).toMatchObject({
      headline: "Hi",
      primaryText: null,
      source: null,
      assets: [
        { mediaId: "img", role: "PRIMARY_IMAGE" },
        { mediaId: "logo", role: "LOGO" },
      ],
    });
    expect(input.assets[0]).not.toHaveProperty("previewUri");
  });

  it("sends the source only for promoted content", () => {
    expect(
      toCreativeInput(form({ sourceType: "SHOP_PRODUCT", sourceId: "j1" })).source,
    ).toBeNull();
    expect(
      toCreativeInput(
        form({ creativeType: "PROMOTED_CONTENT", sourceType: "SHOP_PRODUCT", sourceId: "j1" }),
      ).source,
    ).toEqual({ type: "SHOP_PRODUCT", id: "j1" });
  });

  it("restores assets in display order from a creative", () => {
    const back = formFromCreative({
      name: "x",
      creativeType: "DEDICATED",
      format: "CAROUSEL",
      assets: [
        { mediaId: "b", role: "CAROUSEL_IMAGE", displayOrder: 1 },
        { mediaId: "a", role: "CAROUSEL_IMAGE", displayOrder: 0 },
      ],
    } as CreativeView);
    expect(back.assets.map((a) => a.mediaId)).toEqual(["a", "b"]);
  });
});

describe("helpers", () => {
  it("lists distinct formats of the campaign's placements", () => {
    const catalogue: PlacementView[] = [
      { code: "FEED_NATIVE", name: "Feed", surface: "FEED", format: "NATIVE_CARD" },
      { code: "FEED_BANNER", name: "Banner", surface: "FEED", format: "BANNER" },
      { code: "JOBS_NATIVE", name: "Jobs", surface: "JOBS", format: "NATIVE_CARD" },
    ];
    expect(placeableFormats(["FEED_NATIVE", "JOBS_NATIVE"], catalogue)).toEqual(["NATIVE_CARD"]);
    expect(placeableFormats(["FEED_BANNER", "FEED_NATIVE"], catalogue)).toEqual([
      "NATIVE_CARD",
      "BANNER",
    ]);
    expect(placeableFormats([], catalogue)).toEqual([]);
  });

  it("accepts only https URLs", () => {
    expect(isHttpsUrl("https://a.example/x?y=1")).toBe(true);
    expect(isHttpsUrl("http://a.example")).toBe(false);
    expect(isHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpsUrl("https://a b")).toBe(false);
  });
});
