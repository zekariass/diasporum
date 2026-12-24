/** Feature sections as text tabs under the header (Shop, Dating). */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";

import { SectionTabs } from "@/shared/components/section-tabs";

jest.mock("@/global.css", () => ({}));
jest.mock("expo-router", () => {
  const mockRouter = { navigate: jest.fn() };
  return { router: mockRouter, useRouter: () => mockRouter };
});

const ITEMS = [
  { key: "browse", label: "Browse", href: "/shop/browse" },
  { key: "inbox", label: "Inbox", href: "/shop/inbox", badge: 3 },
];

describe("SectionTabs", () => {
  it("marks the active section and announces unread counts", async () => {
    await render(<SectionTabs items={ITEMS} active="browse" />);
    expect(screen.getByLabelText("Browse").props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByLabelText("Inbox, 3 unread")).toBeTruthy();
    expect(screen.getByText("3")).toBeTruthy();
  });

  it("navigates to another section, not to the one already open", async () => {
    await render(<SectionTabs items={ITEMS} active="browse" />);
    await fireEvent.press(screen.getByLabelText("Browse"));
    expect(router.navigate).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText("Inbox, 3 unread"));
    expect(router.navigate).toHaveBeenCalledWith("/shop/inbox");
  });
});
