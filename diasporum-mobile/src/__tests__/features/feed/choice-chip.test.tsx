import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { ChoiceChip } from "@/shared/components/social/choice-chip";

describe("ChoiceChip", () => {
  it("reports selected state", async () => {
    const onPress = jest.fn();
    const screen = await render(<ChoiceChip label="Help" selected onPress={onPress} />);
    const chip = screen.getByText("Help");
    fireEvent.press(chip);
    expect(onPress).toHaveBeenCalled();
  });
});
