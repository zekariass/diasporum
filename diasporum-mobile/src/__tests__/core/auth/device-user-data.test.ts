import AsyncStorage from "@react-native-async-storage/async-storage";

import { clearDeviceUserData } from "@/core/auth/device-user-data";
import { loadWalletTickets, saveWalletTickets } from "@/features/events/utils/ticket-wallet-cache";

const ticket = { id: "t1", eventId: "e1", qrPayload: "qr", status: "VALID" } as never;

describe("clearDeviceUserData", () => {
  beforeEach(() => AsyncStorage.clear());

  it("removes every user's cached tickets and nothing else", async () => {
    await saveWalletTickets("u1", [ticket]);
    await saveWalletTickets("u2", [ticket]);
    await AsyncStorage.setItem("diasporum:theme", "dark");
    expect(await loadWalletTickets("u1")).toHaveLength(1);

    await clearDeviceUserData();
    expect(await loadWalletTickets("u1")).toBeNull();
    expect(await loadWalletTickets("u2")).toBeNull();
    expect(await AsyncStorage.getItem("diasporum:theme")).toBe("dark");
  });

  it("never throws, so it can't block signing out", async () => {
    jest.spyOn(AsyncStorage, "getAllKeys").mockRejectedValueOnce(new Error("disk"));
    await expect(clearDeviceUserData()).resolves.toBeUndefined();
  });
});
