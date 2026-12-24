import { shownVariantLabel } from "@/features/shop/utils/variant-label";

describe("shownVariantLabel", () => {
  it("hides the implicit Default variant and blanks", () => {
    expect(shownVariantLabel("Default")).toBeNull();
    expect(shownVariantLabel(" default ")).toBeNull();
    expect(shownVariantLabel("")).toBeNull();
    expect(shownVariantLabel(null)).toBeNull();
  });

  it("keeps real variant names", () => {
    expect(shownVariantLabel("Large · Gold")).toBe("Large · Gold");
  });
});
