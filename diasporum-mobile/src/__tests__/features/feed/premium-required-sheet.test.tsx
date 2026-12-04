import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { PremiumRequiredSheet } from "@/features/feed/components/premium-required-sheet";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

describe("PremiumRequiredSheet", () => {
  it("offers Start Premium and a post-only-here fallback", async () => {
    const onStart = jest.fn();
    const onDismiss = jest.fn();
    const screen = await render(
      <PremiumRequiredSheet visible communityName="Ethiopians in the UK" onStart={onStart} onDismiss={onDismiss} />,
    );
    fireEvent.press(screen.getByLabelText("Start Premium"));
    expect(onStart).toHaveBeenCalled();
    fireEvent.press(screen.getByText("Post only to Ethiopians in the UK"));
    expect(onDismiss).toHaveBeenCalled();
  });
});

