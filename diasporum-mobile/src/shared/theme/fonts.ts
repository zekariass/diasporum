/**
 * Inter is loaded as one font family per weight (Inter_400Regular …
 * Inter_700Bold), so `fontWeight` alone can't select a weight: iOS keeps the
 * face that was named and Android synthesizes a fake bold. `interFace` turns
 * a style's `fontWeight` into the matching Inter family, so `{ fontWeight:
 * "700" }` renders Inter Bold on both platforms.
 *
 * Styles naming any other family (monospace, system) are returned unchanged.
 */
import { StyleSheet, type StyleProp, type TextStyle } from "react-native";

import { Fonts } from "@/constants/theme";

const INTER_FACES = new Set<string>([
  Fonts.regular,
  Fonts.medium,
  Fonts.semiBold,
  Fonts.bold,
]);

export function interFamilyFor(weight: TextStyle["fontWeight"]): string {
  switch (String(weight)) {
    case "500":
    case "medium":
      return Fonts.medium;
    case "600":
    case "semibold":
      return Fonts.semiBold;
    case "700":
    case "800":
    case "900":
    case "bold":
    case "heavy":
    case "black":
      return Fonts.bold;
    default:
      return Fonts.regular;
  }
}

export function interFace(style: StyleProp<TextStyle>): StyleProp<TextStyle> {
  if (style == null) return style;
  const flat = StyleSheet.flatten(style);
  if (!flat || flat.fontWeight == null) return style;
  if (flat.fontFamily != null && !INTER_FACES.has(flat.fontFamily)) return style;
  const { fontWeight, ...rest } = flat;
  return { ...rest, fontFamily: interFamilyFor(fontWeight) };
}
