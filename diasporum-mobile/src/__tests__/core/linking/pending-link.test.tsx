/** A shared link opened while signed out is opened after signing in, once. */
import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { render, waitFor } from "@testing-library/react-native";

import {
  PENDING_LINK_KEY,
  savePendingLink,
  takePendingLink,
  useOpenPendingLink,
  useRememberBlockedLink,
} from "@/core/linking/pending-link";
import { clearDeviceUserData } from "@/core/auth/device-user-data";

const mockRouter = { push: jest.fn() };
let mockPathname = "/";
jest.mock("expo-router", () => ({
  usePathname: () => mockPathname,
  useRouter: () => mockRouter,
}));

const ID = "3f2b8c1e-0d4a-4c7b-9a51-6f0e2d9b7c88";
const POST = `/posts/${ID}`;
type Access = Parameters<typeof useRememberBlockedLink>[0];

function Gate({ access }: { access: Access }) {
  useRememberBlockedLink(access);
  return null;
}
function Home() {
  useOpenPendingLink();
  return null;
}
beforeEach(async () => {
  jest.clearAllMocks();
  mockPathname = "/";
  await AsyncStorage.clear();
});

it.each([POST, `/events/${ID}`, `/community/${ID}`])("keeps %s through signing in", async (path) => {
  mockPathname = path;
  const gate = await render(<Gate access="pending" />);
  await gate.rerender(<Gate access="blocked" />);
  await gate.unmount();

  mockPathname = "/";
  await render(<Home />);
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith(path));
  await render(<Home />);
  expect(mockRouter.push).toHaveBeenCalledTimes(1);
});

it("waits for Home before opening it", async () => {
  await savePendingLink(POST);
  mockPathname = "/profile/edit";
  const view = await render(<Home />);
  expect(mockRouter.push).not.toHaveBeenCalled();
  mockPathname = "/";
  await view.rerender(<Home />);
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith(POST));
});

it("doesn't keep the screen someone signs out from", async () => {
  mockPathname = POST;
  const gate = await render(<Gate access="open" />);
  await gate.rerender(<Gate access="blocked" />);
  expect(await takePendingLink()).toBeNull();
});

it("only keeps shared links, for a day, until sign-out", async () => {
  await savePendingLink("/settings/security");
  await savePendingLink("/events/create");
  expect(await AsyncStorage.getItem(PENDING_LINK_KEY)).toBeNull();

  await savePendingLink(POST);
  const later = jest.spyOn(Date, "now").mockReturnValue(Date.now() + 25 * 60 * 60 * 1000);
  expect(await takePendingLink()).toBeNull();
  later.mockRestore();

  await savePendingLink(POST);
  await clearDeviceUserData();
  expect(await takePendingLink()).toBeNull();

  await AsyncStorage.setItem(PENDING_LINK_KEY, "not json");
  expect(await takePendingLink()).toBeNull();
});
