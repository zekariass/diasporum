import React from "react";
import { fireEvent, render } from "@testing-library/react-native";

import NotFoundScreen from "@/app/+not-found";

const mockReplace = jest.fn();
jest.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  useRouter: () => ({ replace: mockReplace }),
}));

describe("a link that leads nowhere", () => {
  it("says so and offers the way home", async () => {
    const view = await render(<NotFoundScreen />);
    expect(view.getByText("This page doesn't exist")).toBeTruthy();
    await fireEvent.press(view.getByText("Go to Home"));
    expect(mockReplace).toHaveBeenCalledWith("/");
  });
});
