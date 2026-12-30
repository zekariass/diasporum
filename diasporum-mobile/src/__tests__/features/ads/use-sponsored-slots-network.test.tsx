/**
 * The serve response's networkFill becomes the number of Google ad slots, but
 * only for AdMob, only for the community that was asked about, and only in a
 * build that has an ad unit.
 */
import { renderHook, waitFor } from "@testing-library/react-native";

import { useSponsoredSlots } from "@/features/ads/hooks/use-sponsored-slots";

const mockGet = jest.fn();
let mockUnit: string | null = "unit";
const mockSession = { apiClient: { get: (...a: unknown[]) => mockGet(...a), post: jest.fn() } };
jest.mock("@/core/session/session-provider", () => ({ useSession: () => mockSession }));
jest.mock("@/features/ads/network/admob-units", () => ({ nativeAdUnitId: () => mockUnit }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));

beforeEach(() => {
  mockGet.mockReset();
  mockUnit = "unit";
});

const load = async (communityId = "c1") => {
  const hook = await renderHook(() => useSponsoredSlots("FEED_NATIVE", communityId, { limit: 3 }));
  await waitFor(() => expect(mockGet).toHaveBeenCalled());
  return hook;
};

it("passes on the Google slots the server allows", async () => {
  mockGet.mockResolvedValue({ items: [], networkFill: { provider: "ADMOB", slots: 2 } });
  const { result } = await load();
  await waitFor(() => expect(result.current.networkSlots).toBe(2));
});

it("is 0 without networkFill, for another provider, or without an ad unit", async () => {
  mockGet.mockResolvedValue({ items: [] });
  const a = await load();
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1));
  expect(a.result.current.networkSlots).toBe(0);

  mockGet.mockResolvedValue({ items: [], networkFill: { provider: "OTHER", slots: 3 } });
  const b = await load();
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
  expect(b.result.current.networkSlots).toBe(0);

  mockUnit = null;
  mockGet.mockResolvedValue({ items: [], networkFill: { provider: "ADMOB", slots: 3 } });
  const c = await load();
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(3));
  expect(c.result.current.networkSlots).toBe(0);
});

it("never shows more than 5", async () => {
  mockGet.mockResolvedValue({ items: [], networkFill: { provider: "ADMOB", slots: 50 } });
  const { result } = await load();
  await waitFor(() => expect(result.current.networkSlots).toBe(5));
});
