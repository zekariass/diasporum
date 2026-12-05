/** Home vs viewing: the move confirmation, the no-home notice and the merged feed. */
import React from "react";
import { Alert } from "react-native";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react-native";

import { getViewingAll, setViewingAll } from "@/core/session/feed-scope";
import { HomeNotice } from "@/features/communities/components/home-notice";
import { confirmCountryMove, moveMessage } from "@/features/communities/utils/confirm-country-move";
import { postingRule } from "@/features/communities/utils/posting-rule";
import { sharesCountry } from "@/features/communities/utils/shared-country";
import { joinedCommunities } from "@/features/matchmaking/utils/dating-communities";
import { useFeed } from "@/features/feed/hooks/use-feed";
import { byRelevance, listedCommunities, toggleChoice } from "@/features/onboarding/utils/starting-communities";

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
const mockJoin = jest.fn(async (_id: string) => undefined);
const mockSession = {
  activeCommunityId: "a",
  memberships: [{ communityId: "a" }, { communityId: "b" }],
};

jest.mock("@/global.css", () => ({}));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => {}) }));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient, joinCommunity: mockJoin, session: mockSession }),
}));

const move = {
  homeChanges: true,
  currentHome: { id: "a", name: "Ethiopians in Germany" },
  newHome: { id: "b", name: "Ethiopians in France" },
  allowed: true,
  nextChangeAllowedAt: null,
  cooldownDays: 30,
};

beforeEach(() => {
  jest.clearAllMocks();
  setViewingAll(false);
});

describe("moving home", () => {
  it("spells out what changes before saving", () => {
    expect(moveMessage(move)).toContain("Home changes from Ethiopians in Germany to Ethiopians in France.");
    expect(moveMessage(move)).toContain("30 days");
    expect(moveMessage({ ...move, newHome: null })).toContain("no community for those countries yet");
  });

  it("goes ahead without asking when the home stays put", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    mockClient.get.mockResolvedValue({ ...move, homeChanges: false });
    await expect(confirmCountryMove(mockClient as never, { currentCountryId: "fr" })).resolves.toBe(true);
    expect(mockClient.get).toHaveBeenCalledWith(
      "/api/v1/me/community-move?currentCountryId=fr",
      { authenticated: true },
    );
    expect(alert).not.toHaveBeenCalled();
  });

  it("waits for a yes, and refuses during the waiting period", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => buttons?.[1]?.onPress?.());
    mockClient.get.mockResolvedValue(move);
    await expect(confirmCountryMove(mockClient as never, { currentCountryId: "fr" })).resolves.toBe(true);

    alert.mockImplementation(() => {});
    mockClient.get.mockResolvedValue({ ...move, allowed: false, nextChangeAllowedAt: "2027-01-04T00:00:00Z" });
    await expect(confirmCountryMove(mockClient as never, { currentCountryId: "fr" })).resolves.toBe(false);
    expect(alert).toHaveBeenLastCalledWith("You can\u2019t move your home yet", expect.stringContaining("once every 30 days"));
  });
});

describe("no home community", () => {
  const answers = (newHome: unknown, waiting: boolean) =>
    mockClient.get.mockImplementation(async (path: string) =>
      path === "/api/v1/me/community-waitlist" ? { waiting } : { ...move, currentHome: null, newHome },
    );

  it("offers to say when one opens", async () => {
    answers(null, false);
    mockClient.put.mockResolvedValue({ waiting: true });
    await render(<HomeNotice />);
    await fireEvent.press(await screen.findByLabelText("Tell me when it opens"));
    await waitFor(() =>
      expect(mockClient.put).toHaveBeenCalledWith("/api/v1/me/community-waitlist", undefined, { authenticated: true }),
    );
  });

  it("offers to join it once it is open", async () => {
    answers({ id: "n", name: "Ethiopians in Italy" }, false);
    await render(<HomeNotice />);
    await fireEvent.press(await screen.findByLabelText("Join"));
    await waitFor(() => expect(mockJoin).toHaveBeenCalledWith("n"));
  });
});

describe("all communities", () => {
  it("reads the merged feed while chosen, and one community otherwise", async () => {
    mockClient.get.mockResolvedValue({ items: [], nextCursor: null });
    await renderHook(() => useFeed());
    await waitFor(() =>
      expect(mockClient.get.mock.calls.some(([p]) => p.startsWith("/api/v1/feed/community?communityId=a"))).toBe(true),
    );

    await act(async () => setViewingAll(true));
    await waitFor(() =>
      expect(mockClient.get.mock.calls.some(([p]) => p.startsWith("/api/v1/feed/all-communities?mode=FOR_YOU"))).toBe(true),
    );
    expect(getViewingAll()).toBe(true);
  });
});

describe("starting communities", () => {
  const c = (id: string, originCountryId: string, destinationCountryId: string) =>
    ({ id, name: id, slug: id, originCountryId, destinationCountryId, description: null, active: true });

  it("lists shared origin first, then shared residence", () => {
    const list = [c("other", "x", "y"), c("near", "x", "it"), c("kin", "et", "y")];
    expect(byRelevance(list, "et", "it").map((i) => i.id)).toEqual(["kin", "near", "other"]);
  });

  it("shows communities sharing neither country only when searched for", () => {
    const list = [c("kin", "et", "y"), c("other", "x", "y")];
    const me = { originCountryId: "et", currentCountryId: "it" };
    expect(listedCommunities(list, [], "", me).map((i) => i.id)).toEqual(["kin"]);
    expect(listedCommunities(list, [], "oth", me).map((i) => i.id)).toEqual(["other"]);
    expect(listedCommunities(list, ["other"], "", me).map((i) => i.id)).toEqual(["kin", "other"]);
  });

  it("stops at ten", () => {
    const ten = Array.from({ length: 10 }, (_, i) => String(i));
    expect(toggleChoice(ten, "more")).toHaveLength(10);
    expect(toggleChoice(ten, "3")).toHaveLength(9);
  });
});

describe("sharing no country", () => {
  const me = { originCountryId: "et", currentCountryId: "de" };

  it("counts either the origin or the residence country", () => {
    expect(sharesCountry({ originCountryId: "et", destinationCountryId: "fr" }, me)).toBe(true);
    expect(sharesCountry({ originCountryId: "er", destinationCountryId: "de" }, me)).toBe(true);
    expect(sharesCountry({ originCountryId: "er", destinationCountryId: "fr" }, me)).toBe(false);
  });

  it("says that dating and the member list stay closed", () => {
    expect(postingRule(false, false)).toContain("Dating and the member list stay closed");
    expect(postingRule(false, true)).not.toContain("Dating");
  });

  it("cannot be chosen for dating", () => {
    const access = {
      defaultCommunityId: "a",
      activeCommunityId: "a",
      communities: [
        { communityId: "a", communityName: "Home", sharesCountry: true },
        { communityId: "b", communityName: "Elsewhere", sharesCountry: false },
      ],
    };
    const memberships = [
      { communityId: "a", status: "ACTIVE" },
      { communityId: "b", status: "ACTIVE" },
    ];
    expect(joinedCommunities({ access, memberships } as never).map((i) => i.id)).toEqual(["a"]);
  });
});
