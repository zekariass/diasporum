/** Create menu: one tile per creatable thing the active community allows, each opening its composer. */
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { router } from "expo-router";

import { CreateSheet } from "@/shared/components/create-sheet";

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));

let mockAccess: unknown = null;
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ session: { access: mockAccess } }),
}));

const access = (modules: Record<string, boolean>) => ({
  defaultCommunityId: "c1",
  activeCommunityId: "c1",
  communities: [{
    communityId: "c1",
    communityName: "Ethiopians in London",
    accessType: "DEFAULT",
    originCountryId: "et",
    destinationCountryId: "gb",
    modules,
  }],
});

function mount(onClose = jest.fn()) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <CreateSheet visible onClose={onClose} />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.mocked(router.push).mockClear();
});
afterEach(() => jest.useRealTimers());

describe("CreateSheet", () => {
  it("offers every item when the community enables its module, and names the community", async () => {
    mockAccess = access({ FEED: true, EVENTS: true, BUSINESS_DIRECTORY: true });
    await mount();
    expect(screen.getByText("Create")).toBeTruthy();
    expect(screen.getByText("In Ethiopians in London")).toBeTruthy();
    for (const label of ["Create post", "Create event", "Create business profile", "Promote"]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
  });

  it("hides items whose module is off; promoting is always offered", async () => {
    mockAccess = access({ FEED: true, EVENTS: false, BUSINESS_DIRECTORY: false });
    await mount();
    expect(screen.getByLabelText("Create post")).toBeTruthy();
    expect(screen.queryByLabelText("Create event")).toBeNull();
    expect(screen.queryByLabelText("Create business profile")).toBeNull();
    expect(screen.getByLabelText("Promote")).toBeTruthy();
  });

  it("closes, then opens the chosen composer", async () => {
    mockAccess = access({ FEED: true, EVENTS: true });
    const onClose = jest.fn();
    await mount(onClose);
    await fireEvent.press(screen.getByLabelText("Create event"));
    await act(async () => { jest.runAllTimers(); });
    expect(onClose).toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith("/(app)/events/create");
  });

  it("falls back to generic copy without a capability snapshot", async () => {
    mockAccess = null;
    await mount();
    expect(screen.getByText("What would you like to share?")).toBeTruthy();
    expect(screen.getByLabelText("Create post")).toBeTruthy();
  });
});
