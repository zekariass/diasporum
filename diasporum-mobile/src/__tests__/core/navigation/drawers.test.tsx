/**
 * App drawer coordination: global left nav, per-feature right drawers
 * (register / unregister / scope focus), community switching and mutual
 * exclusion — plus the no-provider fallback used by single-screen tests.
 */
import React from "react";
import { Pressable, Text } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import {
  NavigationDrawerProvider,
  useNavigationDrawers,
} from "@/core/navigation/drawer-context";
import {
  FeatureRightDrawerScope,
  useFeatureRightDrawer,
} from "@/core/navigation/feature-right-drawer";
import { RightDrawerHost } from "@/core/navigation/right-drawer-shell";
import { NavDrawerButton } from "@/core/navigation/nav-drawer-button";

let mockFocused = true;

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => ({
  useIsFocused: () => mockFocused,
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => "/",
}));

/** Exposes the drawer controls + current state as pressable test hooks. */
function Controls() {
  const { openDrawer, openLeft, openRight, openCommunity, close } = useNavigationDrawers();
  return (
    <>
      <Text testID="state">{openDrawer ?? "none"}</Text>
      <Pressable accessibilityLabel="left" onPress={openLeft} />
      <Pressable accessibilityLabel="right" onPress={openRight} />
      <Pressable accessibilityLabel="community" onPress={openCommunity} />
      <Pressable accessibilityLabel="close" onPress={close} />
    </>
  );
}

function FeatureScreen({ label }: { label: string }) {
  useFeatureRightDrawer(<Text>{label}</Text>);
  return null;
}

function renderWithDrawers(children: React.ReactNode) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <NavigationDrawerProvider>
        <Controls />
        {children}
        <RightDrawerHost />
      </NavigationDrawerProvider>
    </SafeAreaProvider>,
  );
}

const state = () => screen.getByTestId("state").props.children;

beforeEach(() => {
  mockFocused = true;
});

describe("navigation drawers", () => {
  it("makes openRight (button or right-edge swipe) a no-op when no feature drawer is registered", async () => {
    await renderWithDrawers(null);
    await fireEvent.press(screen.getByLabelText("right"));
    expect(state()).toBe("none");
    expect(screen.queryByLabelText("Close drawer")).toBeNull();
  });

  it("opens the registered feature drawer and clears it when the feature unmounts", async () => {
    const view = await renderWithDrawers(<FeatureScreen label="Jobs filters" />);
    await fireEvent.press(screen.getByLabelText("right"));
    expect(state()).toBe("right");
    expect(await screen.findByText("Jobs filters")).toBeTruthy();

    // Leaving the feature unregisters it and closes its open drawer.
    await view.rerender(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <NavigationDrawerProvider>
          <Controls />
          <RightDrawerHost />
        </NavigationDrawerProvider>
      </SafeAreaProvider>,
    );
    expect(state()).toBe("none");
    await fireEvent.press(screen.getByLabelText("right"));
    expect(state()).toBe("none");
  });

  it("keeps the latest registration when an earlier registrant unmounts", async () => {
    function Swap({ showFirst }: { showFirst: boolean }) {
      return (
        <>
          {showFirst ? <FeatureScreen label="First" /> : null}
          <FeatureScreen label="Second" />
        </>
      );
    }
    const wrap = (showFirst: boolean) => (
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <NavigationDrawerProvider>
          <Controls />
          <Swap showFirst={showFirst} />
          <RightDrawerHost />
        </NavigationDrawerProvider>
      </SafeAreaProvider>
    );
    const view = await render(wrap(true));
    await view.rerender(wrap(false)); // "First" unmounts — must not clear "Second"
    await fireEvent.press(screen.getByLabelText("right"));
    expect(await screen.findByText("Second")).toBeTruthy();
    expect(screen.queryByText("First")).toBeNull();
  });

  it("keeps exactly one drawer open at a time, including the community switcher", async () => {
    await renderWithDrawers(<FeatureScreen label="Menu" />);
    await fireEvent.press(screen.getByLabelText("left"));
    expect(state()).toBe("left");
    await fireEvent.press(screen.getByLabelText("community"));
    expect(state()).toBe("community");
    await fireEvent.press(screen.getByLabelText("right"));
    expect(state()).toBe("right");
    await fireEvent.press(screen.getByLabelText("left"));
    expect(state()).toBe("left");
    await fireEvent.press(screen.getByLabelText("close"));
    expect(state()).toBe("none");
  });

  it("opens the global navigation from NavDrawerButton", async () => {
    await renderWithDrawers(<NavDrawerButton />);
    await fireEvent.press(screen.getByLabelText("Open navigation menu"));
    expect(state()).toBe("left");
  });

  it("degrades to no-ops outside the provider", async () => {
    await render(
      <>
        <NavDrawerButton />
        <FeatureScreen label="Orphan" />
      </>,
    );
    expect(() => fireEvent.press(screen.getByLabelText("Open navigation menu"))).not.toThrow();
  });
});

describe("feature right-drawer scope", () => {
  function Feature({ withScreenDrawer }: { withScreenDrawer: boolean }) {
    return (
      <FeatureRightDrawerScope fallback={<Text>Feature menu</Text>}>
        {withScreenDrawer ? <FeatureScreen label="Menu + filters" /> : null}
      </FeatureRightDrawerScope>
    );
  }

  it("registers the fallback for every screen of the feature while it is focused", async () => {
    await renderWithDrawers(<Feature withScreenDrawer={false} />);
    await fireEvent.press(screen.getByLabelText("right"));
    expect(await screen.findByText("Feature menu")).toBeTruthy();
  });

  it("lets the mounted discovery screen override the fallback, then restores it", async () => {
    const wrap = (withScreenDrawer: boolean) => (
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <NavigationDrawerProvider>
          <Controls />
          <Feature withScreenDrawer={withScreenDrawer} />
          <RightDrawerHost />
        </NavigationDrawerProvider>
      </SafeAreaProvider>
    );
    const view = await render(wrap(true));
    await fireEvent.press(screen.getByLabelText("right"));
    expect(await screen.findByText("Menu + filters")).toBeTruthy();
    await view.rerender(wrap(false));
    expect(await screen.findByText("Feature menu")).toBeTruthy();
  });

  it("clears the feature's registration when the feature loses focus (no leaking into the next feature)", async () => {
    const wrap = () => (
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <NavigationDrawerProvider>
          <Controls />
          <Feature withScreenDrawer={false} />
          <RightDrawerHost />
        </NavigationDrawerProvider>
      </SafeAreaProvider>
    );
    const view = await render(wrap());
    await fireEvent.press(screen.getByLabelText("right"));
    expect(state()).toBe("right");

    mockFocused = false; // another feature was pushed on top
    await act(async () => {
      await view.rerender(wrap());
    });
    await waitFor(() => expect(state()).toBe("none"));
    await fireEvent.press(screen.getByLabelText("right"));
    expect(state()).toBe("none");

    mockFocused = true; // back to the feature: its drawer returns
    await act(async () => {
      await view.rerender(wrap());
    });
    await fireEvent.press(screen.getByLabelText("right"));
    expect(state()).toBe("right");
    expect(await screen.findByText("Feature menu")).toBeTruthy();
  });
});
