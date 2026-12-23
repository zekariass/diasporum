/** fontWeight picks the matching Inter file (each weight is its own family). */
import { Fonts } from "@/constants/theme";
import { interFace } from "@/shared/theme/fonts";

jest.mock("@/global.css", () => ({}));

describe("interFace", () => {
  it("turns a weight into the Inter family for that weight", () => {
    expect(interFace([{ fontFamily: Fonts.medium }, { fontWeight: "700" }])).toEqual({
      fontFamily: Fonts.bold,
    });
    expect(interFace({ fontWeight: "600", fontSize: 13 })).toEqual({
      fontFamily: Fonts.semiBold,
      fontSize: 13,
    });
    expect(interFace({ fontFamily: Fonts.bold, fontWeight: "400" })).toEqual({
      fontFamily: Fonts.regular,
    });
  });

  it("leaves styles without a weight, or with another family, alone", () => {
    const plain = { fontFamily: Fonts.semiBold, fontSize: 15 };
    expect(interFace(plain)).toBe(plain);
    const mono = { fontFamily: Fonts.mono, fontWeight: "700" as const };
    expect(interFace(mono)).toBe(mono);
  });
});
