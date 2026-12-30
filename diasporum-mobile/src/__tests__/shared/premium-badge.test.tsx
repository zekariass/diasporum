import React from "react";
import { render, screen } from "@testing-library/react-native";

import { IdentityLine } from "@/shared/components/social/identity-line";

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => {
  const { Text } = jest.requireActual("react-native");
  return { Ionicons: (props: { name: string }) => <Text {...props}>{props.name}</Text> };
});

it("marks a Premium member with a diamond, and nobody else", async () => {
  const view = await render(<IdentityLine displayName="Hana" username="hana" time="2h" premium />);
  expect(screen.getByLabelText("Premium member")).toBeTruthy();
  // Never a tick: that would read as "verified".
  expect(screen.getByText("diamond")).toBeTruthy();
  await view.rerender(<IdentityLine displayName="Hana" username="hana" time="2h" />);
  expect(screen.queryByLabelText("Premium member")).toBeNull();
});
