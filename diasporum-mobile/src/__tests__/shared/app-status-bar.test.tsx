import React from "react";
import { render } from "@testing-library/react-native";

import { Colors } from "@/constants/theme";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { ThemeContext } from "@/shared/theme/theme-provider";

const mockStatusBar = jest.fn((_props: { style: string }) => null);
jest.mock("expo-status-bar", () => ({
  StatusBar: (props: { style: string }) => mockStatusBar(props),
}));

it.each([
  ["dark", "light"],
  ["light", "dark"],
] as const)("follows the app theme: %s theme, %s text", async (scheme, style) => {
  await render(
    <ThemeContext.Provider
      value={{ preference: scheme, scheme, tokens: Colors[scheme], setPreference: jest.fn() }}
    >
      <AppStatusBar />
    </ThemeContext.Provider>,
  );
  expect(mockStatusBar).toHaveBeenLastCalledWith({ style });
});
