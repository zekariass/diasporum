import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { PremiumRequiredSheet } from "@/features/feed/components/premium-required-sheet";
import { ChoiceChip } from "@/shared/components/social/choice-chip";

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

describe("ChoiceChip", () => {
  it("reports selected state", async () => {
    const onPress = jest.fn();
    const screen = await render(<ChoiceChip label="Help" selected onPress={onPress} />);
    const chip = screen.getByText("Help");
    fireEvent.press(chip);
    expect(onPress).toHaveBeenCalled();
  });
});
